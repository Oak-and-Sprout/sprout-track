import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { ActivityTile } from '@/src/components/ui/activity-tile';
import { StatusBubble } from "@/src/components/ui/status-bubble";
import { effectiveFeedTime as getEffectiveFeedTime } from "@/src/utils/latestStatus";
import { SleepLogResponse, FeedLogResponse, DiaperLogResponse, PottyLogResponse, NoteResponse, BathLogResponse, PumpLogResponse, PlayLogResponse, MeasurementResponse, MilestoneResponse, MedicineLogResponse, VaccineLogResponse, FoodLogResponse, ActivitySettings } from '@/app/api/types';
import { ArrowDownUp, ChevronDown, ChevronUp } from 'lucide-react';
import { useTheme } from '@/src/context/theme';
import { useLocalization } from '@/src/context/localization';
import './activity-tile-group.css';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
} from '@/src/components/ui/dropdown-menu';
import {
  DEFAULT_ACTIVITY_TILE_ORDER,
  mergeMissingActivityTiles,
} from '@/src/utils/activityTileOrder';

interface ActivityTileGroupProps {
  selectedBaby: {
    id: string;
    feedWarningTime?: string | number;
    diaperWarningTime?: string | number;
    pumpWarningTime?: string | number;
    feedTimerFrom?: string;
  } | null;
  sleepingBabies: Set<string>;
  feedingBabies?: Set<string>;
  sleepStartTime: Record<string, Date>;
  lastSleepEndTime: Record<string, Date>;
  lastFeedTime: Record<string, Date>;
  lastFeedEndTime?: Record<string, Date>;
  lastDiaperTime: Record<string, Date>;
  lastPumpTime: Record<string, Date>;
  feedStartTime?: Record<string, Date>;
  updateUnlockTimer: () => void;
  onSleepClick: () => void;
  onFeedClick: () => void;
  onDiaperClick: () => void;
  onNoteClick: () => void;
  onBathClick: () => void;
  onPumpClick: () => void;
  onMeasurementClick: () => void;
  onMilestoneClick: () => void;
  onMedicineClick: () => void;
  onPlayClick?: () => void;
  onVaccineClick?: () => void;
  onFoodClick?: () => void;
  onPhotoClick?: () => void;
  onPottyClick?: () => void;
  photosEnabled?: boolean;
}

/**
 * ActivityTileGroup component displays a group of activity tiles for tracking baby activities
 * 
 * This component is responsible for rendering the activity buttons in the log entry page
 * and displaying status bubbles with timing information.
 */
// Activity type definition
type ActivityType = (typeof DEFAULT_ACTIVITY_TILE_ORDER)[number];

export function ActivityTileGroup({
  selectedBaby,
  sleepingBabies,
  feedingBabies,
  sleepStartTime,
  lastSleepEndTime,
  lastFeedTime,
  lastFeedEndTime,
  lastDiaperTime,
  lastPumpTime,
  feedStartTime,
  updateUnlockTimer,
  onSleepClick,
  onFeedClick,
  onDiaperClick,
  onNoteClick,
  onBathClick,
  onPumpClick,
  onMeasurementClick,
  onMilestoneClick,
  onMedicineClick = () => {
    // Default implementation if not provided
    console.log('Medicine click handler not provided');
    // Open the medicine form directly if available
    const medicineForm = document.getElementById('medicine-form');
    if (medicineForm) {
      (medicineForm as HTMLElement).click();
    }
  },
  onPlayClick = () => {},
  onVaccineClick = () => {},
  onFoodClick = () => {},
  onPhotoClick = () => {},
  onPottyClick,
  photosEnabled = true
}: ActivityTileGroupProps) {
  const { theme } = useTheme();
  const { t } = useLocalization();
  
  // Helper function to calculate duration in minutes between two times
  const calculateDurationMinutes = (startTime: string, endTime: string): number => {
    const start = new Date(startTime).getTime();
    const end = new Date(endTime).getTime();
    return Math.floor((end - start) / (1000 * 60));
  };
  
  // Helper function to check if duration exceeds 24 hours (1440 minutes)
  const exceeds24Hours = (startTime: Date | undefined): boolean => {
    if (!startTime) return false;
    const durationMinutes = calculateDurationMinutes(startTime.toISOString(), new Date().toISOString());
    return durationMinutes >= 1440; // 24 hours = 1440 minutes
  };
  
  if (!selectedBaby?.id) return null;

  // Define all activity types
  const allActivityTypes: ActivityType[] = [...DEFAULT_ACTIVITY_TILE_ORDER];
  
  // State for visible activities and their order
  const [visibleActivities, setVisibleActivities] = useState<Set<ActivityType>>(
    () => new Set(allActivityTypes)
  );
  
  // State for activity order
  const [activityOrder, setActivityOrder] = useState<ActivityType[]>([...allActivityTypes]);
  
  // State for drag and drop
  const [draggedActivity, setDraggedActivity] = useState<ActivityType | null>(null);
  const touchTimeoutRef = React.useRef<NodeJS.Timeout | null>(null); // Ref for touch start timeout
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrolledRef = useRef(false);

  // Convert vertical wheel to horizontal scroll. Do not listen to
  // `scroll`: CSS snap fires it on load, and that is the jump we undo.
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    let touchStartX = 0;
    const handleWheel = (e: WheelEvent) => {
      if (e.deltaX !== 0 || e.deltaY !== 0) scrolledRef.current = true;
      if (e.deltaY !== 0) {
        e.preventDefault();
        container.scrollLeft += e.deltaY;
      }
    };
    const handleTouchStart = (e: TouchEvent) => {
      touchStartX = e.touches[0].clientX;
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (Math.abs(e.touches[0].clientX - touchStartX) > 8) {
        scrolledRef.current = true;
      }
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: true });
    return () => {
      container.removeEventListener('wheel', handleWheel);
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
    };
  }, []);

  // Settings load reorders tiles; snap then jumps the row. Pin to 0
  // until the user moves it. The extra frame catches snap after layout.
  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || scrolledRef.current) return;
    container.scrollLeft = 0;
    const frame = requestAnimationFrame(() => {
      if (!scrolledRef.current) container.scrollLeft = 0;
    });
    return () => cancelAnimationFrame(frame);
  });

  // Refs for the move up/down menu items, keyed by `${activity}:up` / `${activity}:down`,
  // so focus can be restored after a reorder re-renders (moves) the dropdown rows
  const moveButtonRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pendingMoveFocusRef = useRef<string | null>(null);

  // Restore focus to the activated move menu item after a keyboard reorder
  useEffect(() => {
    const key = pendingMoveFocusRef.current;
    if (!key) return;
    pendingMoveFocusRef.current = null;
    const item = moveButtonRefs.current[key];
    if (item && !item.hasAttribute('data-disabled')) {
      item.focus();
    } else {
      // The activity reached a boundary and this menu item became disabled;
      // move focus to the opposite-direction item on the same row
      const [activityKey, direction] = key.split(':');
      const sibling = moveButtonRefs.current[`${activityKey}:${direction === 'up' ? 'down' : 'up'}`];
      sibling?.focus();
    }
  }, [activityOrder]);

  // State for tracking if settings have been loaded
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  
  // State for tracking the current caretaker ID
  const [caretakerId, setCaretakerId] = useState<string | null>(null);
  
  // Get caretaker ID from localStorage and listen for changes
  useEffect(() => {
    // Initialize caretaker ID from localStorage
    const storedCaretakerId = localStorage.getItem('caretakerId');
    setCaretakerId(storedCaretakerId);
    
    // Listen for changes to caretakerId in localStorage
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'caretakerId' && e.newValue !== caretakerId) {
        console.log(`Caretaker ID changed in localStorage: ${caretakerId} -> ${e.newValue}`);
        setCaretakerId(e.newValue);
        setSettingsLoaded(false);
        scrolledRef.current = false;
        setSettingsModified(false); // Reset modified flag when caretaker changes
      }
    };
    
    // Listen for custom caretaker change event
    const handleCaretakerChange = (e: CustomEvent) => {
      const newCaretakerId = e.detail?.caretakerId;
      if (newCaretakerId !== caretakerId) {
        console.log(`Caretaker ID changed via event: ${caretakerId} -> ${newCaretakerId}`);
        setCaretakerId(newCaretakerId);
        setSettingsLoaded(false);
        scrolledRef.current = false;
        setSettingsModified(false); // Reset modified flag when caretaker changes
      }
    };
    
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('caretakerChanged', handleCaretakerChange as EventListener);
    
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('caretakerChanged', handleCaretakerChange as EventListener);
    };
  }, [caretakerId]);
  
  // Load activity settings from the server when caretakerId changes or settings need to be reloaded
  useEffect(() => {
    const loadActivitySettings = async () => {
      // Don't try to load settings if there's no caretakerId (user is logged out)
      if (!caretakerId) {
        console.log('No caretakerId, using default settings');
        setDefaultSettings();
        return;
      }
      
      try {
        console.log(`Loading activity settings for caretakerId: ${caretakerId}`);
        
        // Fetch activity settings from the API with the current caretakerId
        const authToken = localStorage.getItem('authToken');
        const response = await fetch(`/api/activity-settings?caretakerId=${caretakerId}`, {
          headers: authToken ? { 'Authorization': `Bearer ${authToken}` } : {}
        });
        
        // Handle 401 Unauthorized specifically (expected when logged out)
        if (response.status === 401) {
          console.log('Not authenticated, using default settings');
          setDefaultSettings();
          return;
        }
        
        if (response.ok) {
          const data = await response.json();
          
          if (data.success && data.data) {
            console.log(`Successfully loaded settings:`, data.data);
            
            const merged = mergeMissingActivityTiles({
              order: data.data.order,
              visible: data.data.visible,
            });
            const loadedOrder = merged.order as ActivityType[];
            const loadedVisible = new Set(merged.visible as ActivityType[]);
            
            // Store the original loaded settings for comparison
            const originalOrder = [...loadedOrder];
            const originalVisible = new Set(loadedVisible);
            
            // Update state with loaded settings
            setActivityOrder(loadedOrder);
            setVisibleActivities(loadedVisible);
            
            // Mark settings as loaded AFTER state has been updated
            setTimeout(() => {
              setSettingsLoaded(true);
              
              // Store the original settings in a ref for comparison
              // This helps us determine if settings were modified by the user
              originalOrderRef.current = originalOrder;
              originalVisibleRef.current = Array.from(originalVisible) as ActivityType[];
              
              // Reset the modified flag since we just loaded settings
              setSettingsModified(false);
            }, 0);
          } else {
            console.error('Failed to load settings:', data.error || 'Unknown error');
            // Set default settings if loading fails
            setDefaultSettings();
          }
        } else {
          console.error('Failed to load settings, server returned:', response.status);
          // Set default settings if loading fails
          setDefaultSettings();
        }
      } catch (error) {
        console.error('Error loading activity settings:', error);
        // Set default settings if loading fails
        setDefaultSettings();
      }
    };
    
    // Load settings when caretakerId changes or settingsLoaded is false
    if (!settingsLoaded) {
      loadActivitySettings();
    }
  }, [caretakerId, settingsLoaded]);
  
  // Function to set default settings
  const setDefaultSettings = () => {
    // Define all activity types
    const allActivityTypes: ActivityType[] = [...DEFAULT_ACTIVITY_TILE_ORDER];
    
    // Set default order and make all activities visible by default
    setActivityOrder([...allActivityTypes]);
    setVisibleActivities(new Set(allActivityTypes));
    
    // Mark settings as loaded but not modified
    setTimeout(() => {
      setSettingsLoaded(true);
      setSettingsModified(false);
      
      // Store the default settings in the ref
      originalOrderRef.current = [...allActivityTypes];
      originalVisibleRef.current = [...allActivityTypes];
    }, 0);
  };
  
  // Refs to store the original settings for comparison
  const originalOrderRef = React.useRef<ActivityType[]>([...DEFAULT_ACTIVITY_TILE_ORDER]);
  const originalVisibleRef = React.useRef<string[]>([...DEFAULT_ACTIVITY_TILE_ORDER]);
  
  // Track if settings have been modified since loading
  const [settingsModified, setSettingsModified] = useState(false);
  
  // Update settingsModified when order or visibility changes
  useEffect(() => {
    if (settingsLoaded) {
      // Compare current settings with original settings to determine if they've been modified
      const currentOrder = [...activityOrder];
      const currentVisible = Array.from(visibleActivities);
      
      const orderChanged = currentOrder.length !== originalOrderRef.current.length || 
        currentOrder.some((activity, index) => activity !== originalOrderRef.current[index]);
      
      const visibleChanged = currentVisible.length !== originalVisibleRef.current.length ||
        !currentVisible.every(activity => originalVisibleRef.current.includes(activity));
      
      if (orderChanged || visibleChanged) {
        console.log('Settings modified by user action');
        setSettingsModified(true);
      }
    }
  }, [activityOrder, visibleActivities, settingsLoaded]);
  
  // Save activity settings when they change
  useEffect(() => {
    // Don't save until initial settings are loaded AND modified
    if (!settingsLoaded || !settingsModified) {
      return;
    }
    
    // Don't save if caretakerId is null (global settings should only be set explicitly)
    if (caretakerId === null) {
      console.log('Not saving settings: caretakerId is null');
      return;
    }
    
    console.log(`Saving activity settings for caretakerId: ${caretakerId}`);
    
    const saveActivitySettings = async () => {
      try {
        // Prepare settings data with the current caretakerId state
        const settings: ActivitySettings = {
          order: [...activityOrder],
          visible: Array.from(visibleActivities),
          caretakerId: caretakerId
        };
        
        console.log(`Saving settings:`, settings);
        
        // Save settings to the API
        const authToken = localStorage.getItem('authToken');
        const response = await fetch('/api/activity-settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken && { 'Authorization': `Bearer ${authToken}` })
          },
          body: JSON.stringify(settings)
        });
        
        if (!response.ok) {
          console.error('Failed to save activity settings:', await response.text());
        } else {
          console.log('Successfully saved activity settings');
          
          // Update the original settings refs after successful save
          originalOrderRef.current = [...activityOrder];
          originalVisibleRef.current = Array.from(visibleActivities);
        }
      } catch (error) {
        console.error('Error saving activity settings:', error);
      }
    };
    
    // Debounce saving to avoid too many requests
    const timeoutId = setTimeout(saveActivitySettings, 500);
    
    return () => clearTimeout(timeoutId);
  }, [activityOrder, visibleActivities, settingsLoaded, settingsModified, caretakerId]);
  
  // Toggle activity visibility
  const toggleActivity = (activity: ActivityType) => {
    const newVisibleActivities = new Set(visibleActivities);
    if (newVisibleActivities.has(activity)) {
      newVisibleActivities.delete(activity);
    } else {
      newVisibleActivities.add(activity);
    }
    setVisibleActivities(newVisibleActivities);
  };

  // Move activity up in order
  const moveActivityUp = (activity: ActivityType) => {
    const index = activityOrder.indexOf(activity);
    if (index > 0) {
      const newOrder = [...activityOrder];
      [newOrder[index - 1], newOrder[index]] = [newOrder[index], newOrder[index - 1]];
      setActivityOrder(newOrder);
    }
  };

  // Move activity down in order
  const moveActivityDown = (activity: ActivityType) => {
    const index = activityOrder.indexOf(activity);
    if (index < activityOrder.length - 1) {
      const newOrder = [...activityOrder];
      [newOrder[index], newOrder[index + 1]] = [newOrder[index + 1], newOrder[index]];
      setActivityOrder(newOrder);
    }
  };

  // Activity display names for the menu
  const activityDisplayNames: Record<ActivityType, string> = {
    sleep: t('Sleep'),
    feed: t('Feed'),
    diaper: t('Diaper'),
    note: t('Note'),
    photo: t('Photo'),
    bath: t('Bath'),
    pump: t('Pump'),
    measurement: t('Measurement'),
    milestone: t('Milestone'),
    medicine: t('Medicine'),
    play: t('Activity'),
    vaccine: t('Vaccines'),
    food: t('Food'),
    potty: t('Potty')
  };

  // Function to render activity tile based on type
  const renderActivityTile = (activity: ActivityType) => {
    if (!visibleActivities.has(activity)) return null;

    switch (activity) {
    case 'sleep': {
      return (
        <div key="sleep" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
          <ActivityTile
            activity={{
              type: 'NAP', // Using a valid SleepType enum value
              id: 'sleep-button',
              babyId: selectedBaby.id,
              startTime: sleepStartTime[selectedBaby.id] ? sleepStartTime[selectedBaby.id].toISOString() : new Date().toISOString(),
              endTime: sleepingBabies.has(selectedBaby.id) ? null : new Date().toISOString(),
              duration: sleepingBabies.has(selectedBaby.id) ? null : 0,
              location: null,
              quality: null,
              caretakerId: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              deletedAt: null
            } as unknown as SleepLogResponse}
            title={selectedBaby?.id && sleepingBabies.has(selectedBaby.id) ? t('End Sleep') : t('Sleep')}
            variant="sleep"
            isButton={true}
            onClick={() => {
              updateUnlockTimer();
              onSleepClick();
            }}
          />
          {selectedBaby?.id && (
            sleepingBabies.has(selectedBaby.id) ? (
              !exceeds24Hours(sleepStartTime[selectedBaby.id]) && (
                <StatusBubble
                  status="sleeping"
                  durationInMinutes={0}
                  startTime={sleepStartTime[selectedBaby.id]?.toISOString()}
                />
              )
            ) : (
              !sleepStartTime[selectedBaby.id] && lastSleepEndTime[selectedBaby.id] && !exceeds24Hours(lastSleepEndTime[selectedBaby.id]) && (
                <StatusBubble
                  status="awake"
                  durationInMinutes={calculateDurationMinutes(
                    lastSleepEndTime[selectedBaby.id].toISOString(),
                    new Date().toISOString()
                  )}
                  startTime={lastSleepEndTime[selectedBaby.id].toISOString()}
                  activityType="sleep"
                />
              )
            )
          )}
          </div>
        );
      }
      case 'feed': {
        const isBabyFeeding = selectedBaby?.id && feedingBabies?.has(selectedBaby.id);
        return (
          <div key="feed" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                type: 'BOTTLE',
                id: 'feed-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                amount: null,
                side: null,
                food: null,
                unitAbbr: null,
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as FeedLogResponse}
              title={isBabyFeeding ? t('End Feed') : t('Feed')}
              variant="feed"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onFeedClick();
              }}
            />
            {isBabyFeeding ? (
              <StatusBubble
                status="feedActive"
                durationInMinutes={0}
              />
            ) : (
              (() => {
                const feedEndTime = lastFeedEndTime?.[selectedBaby.id!];
                const feedStartTimeVal = lastFeedTime[selectedBaby.id!];
                const effectiveFeedTime = getEffectiveFeedTime(feedStartTimeVal, feedEndTime, selectedBaby?.feedTimerFrom);

                return selectedBaby?.id && effectiveFeedTime && !exceeds24Hours(effectiveFeedTime) && (
                  <StatusBubble
                    status="feed"
                    durationInMinutes={0}
                    startTime={effectiveFeedTime.toISOString()}
                    warningTime={selectedBaby.feedWarningTime as string}
                    activityType="feed"
                  />
                );
              })()
            )}
          </div>
        );
      }
      case 'diaper': {
        return (
          <div key="diaper" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                type: 'WET',
                id: 'diaper-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                condition: null,
                color: null,
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as DiaperLogResponse}
              title={t('Diaper')}
              variant="diaper"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onDiaperClick();
              }}
            />
            {selectedBaby?.id && lastDiaperTime[selectedBaby.id] && !exceeds24Hours(lastDiaperTime[selectedBaby.id]) && (
              <StatusBubble
                status="diaper"
                durationInMinutes={0}
                startTime={lastDiaperTime[selectedBaby.id].toISOString()}
                warningTime={selectedBaby.diaperWarningTime as string}
                activityType="diaper"
              />
            )}
          </div>
        );
      }
      case 'potty':
        return (
          <div key="potty" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'potty-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                outcome: 'SUCCESS',
                what: null,
                notes: null,
                caretakerId: null,
                familyId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as PottyLogResponse}
              title={t('Potty')}
              variant="potty"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onPottyClick?.();
              }}
            />
          </div>
        );
      case 'note':
        return (
          <div key="note" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'note-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                content: '',
                category: 'Note',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as NoteResponse}
              title={t('Note')}
              variant="note"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onNoteClick();
              }}
            />
          </div>
        );
      case 'photo':
        return (
          <div key="photo" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'photo-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                content: '',
                category: 'Photo',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as NoteResponse}
              title={t('Photo')}
              variant="default"
              isButton={true}
              icon={
                // rounded-full + slight zoom crops the light antialiasing halo
                // baked into the icon's edge (visible against dark backgrounds)
                <span className="block h-16 w-16 overflow-hidden rounded-full" aria-hidden="true">
                  <img src="/photo-192.png" alt="" width={64} height={64} className="h-full w-full scale-[1.06] object-cover" />
                </span>
              }
              onClick={() => {
                updateUnlockTimer();
                onPhotoClick();
              }}
            />
          </div>
        );
      case 'bath':
        return (
          <div key="bath" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'bath-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                soapUsed: false,
                shampooUsed: false,
                waterTemperature: null,
                duration: null,
                notes: '',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as BathLogResponse}
              title={t('Bath')}
              variant="bath"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onBathClick();
              }}
            />
          </div>
        );
      case 'pump':
        return (
          <div key="pump" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'pump-button',
                babyId: selectedBaby.id,
                startTime: new Date().toISOString(),
                endTime: null,
                duration: null,
                leftAmount: null,
                rightAmount: null,
                totalAmount: null,
                unitAbbr: null,
                notes: '',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as PumpLogResponse}
              title={t('Pump')}
              variant="pump"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onPumpClick();
              }}
            />
            {lastPumpTime[selectedBaby.id] && !exceeds24Hours(lastPumpTime[selectedBaby.id]) && (
              <StatusBubble
                status="pump"
                durationInMinutes={0}
                startTime={lastPumpTime[selectedBaby.id].toISOString()}
                warningTime={selectedBaby.pumpWarningTime as string}
                activityType="pump"
              />
            )}
          </div>
        );
      case 'measurement':
        return (
          <div key="measurement" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'measurement-button',
                babyId: selectedBaby.id,
                date: new Date().toISOString(),
                type: 'WEIGHT',
                value: 0,
                unit: 'lb',
                notes: '',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              }as unknown as MeasurementResponse}
              title={t('Measurement')}
              variant="measurement"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onMeasurementClick();
              }}
            />
          </div>
        );
      case 'milestone':
        return (
          <div key="milestone" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'milestone-button',
                babyId: selectedBaby.id,
                date: new Date().toISOString(),
                title: 'New Milestone',
                description: '',
                category: 'MOTOR',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as MilestoneResponse}
              title={t('Milestone')}
              variant="milestone"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onMilestoneClick();
              }}
            />
          </div>
        );
      case 'play':
        return (
          <div key="play" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'play-button',
                babyId: selectedBaby.id,
                startTime: new Date().toISOString(),
                endTime: null,
                duration: null,
                type: 'TUMMY_TIME',
                location: null,
                activities: null,
                caretakerId: null,
                familyId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as PlayLogResponse}
              title={t('Activity')}
              variant="play"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onPlayClick();
              }}
            />
          </div>
        );
      case 'medicine':
        return (
          <div key="medicine" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'medicine-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                doseAmount: 0,
                medicineId: '',
                medicine: {
                  id: '',
                  name: 'Medicine',
                  typicalDoseSize: 0,
                  unitAbbr: '',
                  doseMinTime: '00:30',
                  active: true
                },
                unitAbbr: '',
                notes: '',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as MedicineLogResponse}
              title={t('Medicine')}
              variant="medicine"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onMedicineClick();
              }}
            />
          </div>
        );
      case 'vaccine':
        return (
          <div key="vaccine" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'vaccine-button',
                babyId: selectedBaby.id,
                time: new Date().toISOString(),
                vaccineName: 'Vaccine',
                doseNumber: null,
                site: null,
                notes: '',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as VaccineLogResponse}
              title={t('Vaccines')}
              variant="vaccine"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onVaccineClick();
              }}
            />
          </div>
        );
      case 'food':
        return (
          <div key="food" className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
            <ActivityTile
              activity={{
                id: 'food-button',
                babyId: selectedBaby.id,
                foodId: '',
                time: new Date().toISOString(),
                enjoyment: null,
                hadReaction: false,
                reactionDescription: null,
                notes: '',
                caretakerId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deletedAt: null
              } as unknown as FoodLogResponse}
              title={t('Food')}
              variant="food"
              isButton={true}
              onClick={() => {
                updateUnlockTimer();
                onFoodClick();
              }}
            />
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="activity-tile-group">
      <div ref={scrollContainerRef} className="flex overflow-x-auto overscroll-x-contain border-0 no-scrollbar snap-x snap-proximity relative p-2 gap-1">
        {/* Render activity tiles based on order and visibility */}
        {activityOrder
          .filter(activity => activity !== 'photo' || photosEnabled)
          .map(activity => renderActivityTile(activity))}

        {/* Configure Button for customizing activity tiles */}
        <div className="relative w-[82px] min-h-24 flex-shrink-0 snap-start">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="w-full h-full bg-transparent border-0 cursor-pointer p-0 m-0">
              <ActivityTile
                activity={{
                  id: 'configure-button',
                  babyId: selectedBaby.id,
                  time: new Date().toISOString(),
                  content: '',
                  category: 'Configure',
                  caretakerId: null,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                  deletedAt: null
                } as unknown as NoteResponse}
                title={t('Configure')}
                variant="default"
                isButton={true}
                icon={<img src="/config-128.png" alt="Configure" width={48} height={48} className="object-contain" />}
              />
            </button>
          </DropdownMenuTrigger>
          {/* Apply scrolling directly to DropdownMenuContent */}
          <DropdownMenuContent
            align="end"
            className="p-0"
            avoidCollisions={true}
            collisionPadding={10}
            style={{ maxHeight: 'calc(var(--radix-dropdown-menu-content-available-height, 80vh) - 20px)', overflowY: 'auto' }}
          >
            <div className="p-1">
            {/* Combined Visibility and Reordering Options */}
            {activityOrder.map((activity, index) => (
                <div
                key={`order-${activity}`} 
                className={`flex items-center px-2 py-2 hover:bg-gray-50 hover-background rounded-md my-1 ${draggedActivity === activity ? 'opacity-50 bg-gray-100 draggable-background' : ''} ${draggedActivity && draggedActivity !== activity ? 'hover:bg-emerald-50 hover-emerald' : ''} activity-dropdown-item`}
                draggable="true"
                onDragStart={(e) => {
                  // Original onDragStart logic
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', activity);
                  setDraggedActivity(activity);
                  
                  // Capture a reference to the element for visual feedback (desktop)
                  const element = e.currentTarget as HTMLElement;
                  // Add a delay to make sure the drag effect is visible
                  setTimeout(() => {
                    if (element) {
                      element.classList.add('opacity-50', 'bg-gray-100', 'draggable-background');
                    }
                  }, 0); 
                }}
                onDragEnd={(e) => {
                  setDraggedActivity(null);
                  setDraggedActivity(null);
                  // Remove all highlights (including dark mode)
                  document.querySelectorAll('[draggable="true"]').forEach(el => {
                    el.classList.remove('bg-emerald-50', 'draggable-highlight', 'opacity-50', 'bg-gray-100', 'draggable-background');
                  });
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  if (draggedActivity && draggedActivity !== activity) {
                    e.currentTarget.classList.add('bg-emerald-50', 'draggable-highlight');
                  }
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.currentTarget.classList.remove('bg-emerald-50', 'draggable-highlight');
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.classList.remove('bg-emerald-50', 'draggable-highlight');
                  
                  const droppedActivity = e.dataTransfer.getData('text/plain') as ActivityType;
                  
                  if (droppedActivity && droppedActivity !== activity) {
                    const newOrder = [...activityOrder];
                    const draggedIndex = newOrder.indexOf(droppedActivity);
                    const targetIndex = newOrder.indexOf(activity);
                    
                    // Remove the dragged item
                    newOrder.splice(draggedIndex, 1);
                    // Insert it at the new position
                    newOrder.splice(targetIndex, 0, droppedActivity);
                    
                    setActivityOrder(newOrder);
                  }
                }}
                // Touch event handlers for mobile support
                onTouchStart={(e) => {
                  // Store the initial touch position
                  const touch = e.touches[0];
                  const targetElement = e.currentTarget as HTMLElement; // Cast here
                  targetElement.setAttribute('data-touch-start-x', touch.clientX.toString());
                  targetElement.setAttribute('data-touch-start-y', touch.clientY.toString());

                  // Clear any previous timeout
                  if (touchTimeoutRef.current) {
                    clearTimeout(touchTimeoutRef.current);
                  }

                  // Set a timeout ONLY to set the drag state. Visuals handled by className.
                  touchTimeoutRef.current = setTimeout(() => {
                    setDraggedActivity(activity); 
                    touchTimeoutRef.current = null; // Clear ref after execution
                  }, 150); 
                }}
                onTouchMove={(e) => {
                  if (!draggedActivity) return;
                                    
                  // Find the element under the touch point
                  const touch = e.touches[0];
                  const elementsAtTouch = document.elementsFromPoint(touch.clientX, touch.clientY);
                  
                  // Find the first draggable element in the elements under the touch
                  const touchedElement = elementsAtTouch.find(el => 
                    el.getAttribute('draggable') === 'true' && 
                    el.getAttribute('data-key') && 
                    el.getAttribute('data-key') !== `order-${draggedActivity}`
                  ) as HTMLElement | undefined;
                  
                  // Remove highlight from all items (including dark mode)
                  document.querySelectorAll('[draggable="true"]').forEach(el => {
                    if (el !== e.currentTarget) {
                      el.classList.remove('bg-emerald-50', 'draggable-highlight');
                    }
                  });
                  
                  // Add highlight to the element under touch (including dark mode)
                  if (touchedElement) {
                    touchedElement.classList.add('bg-emerald-50', 'draggable-highlight');
                  }
                }}
                onTouchEnd={(e) => {
                  // Clear the timeout if touch ends before it fires
                  if (touchTimeoutRef.current) {
                    clearTimeout(touchTimeoutRef.current);
                    touchTimeoutRef.current = null;
                  }
                  
                  // Only proceed with drop logic if we actually entered drag mode
                  if (!draggedActivity || draggedActivity !== activity) {
                     // If not dragging this item, reset highlights and state just in case
                     document.querySelectorAll('[draggable="true"]').forEach(el => {
                       el.classList.remove('bg-emerald-50', 'draggable-highlight', 'opacity-50', 'bg-gray-100', 'draggable-background');
                     });
                     if (draggedActivity === activity) setDraggedActivity(null); // Reset if it was this item briefly
                     return; 
                  }
                  
                  // Find the element under the touch point
                  const touch = e.changedTouches[0];
                  const elementsAtTouch = document.elementsFromPoint(touch.clientX, touch.clientY);
                  
                  // Find the first draggable element in the elements under the touch
                  const touchedElement = elementsAtTouch.find(el => 
                    el.getAttribute('draggable') === 'true' && 
                    el.getAttribute('data-key') && 
                    el.getAttribute('data-key') !== `order-${draggedActivity}`
                  ) as HTMLElement | undefined;
                  
                  if (touchedElement) {
                    // Get the activity from the data-key attribute
                    const key = touchedElement.getAttribute('data-key');
                    if (key && key.startsWith('order-')) {
                      const touchedActivity = key.replace('order-', '') as ActivityType;
                      
                      if (touchedActivity !== draggedActivity) {
                        const newOrder = [...activityOrder];
                        const draggedIndex = newOrder.indexOf(draggedActivity);
                        const targetIndex = newOrder.indexOf(touchedActivity);
                        
                        // Remove the dragged item
                        newOrder.splice(draggedIndex, 1);
                        // Insert it at the new position
                        newOrder.splice(targetIndex, 0, draggedActivity);
                        
                        setActivityOrder(newOrder);
                      }
                    }
                  }
                  
                  // Remove all highlights (including self if needed)
                  document.querySelectorAll('[draggable="true"]').forEach(el => {
                    el.classList.remove('bg-emerald-50', 'draggable-highlight', 'opacity-50', 'bg-gray-100', 'draggable-background');
                  });
                  
                  setDraggedActivity(null); // End drag state
                }}
                onTouchCancel={(e) => {
                  // Clear the timeout if touch is cancelled
                  if (touchTimeoutRef.current) {
                    clearTimeout(touchTimeoutRef.current);
                    touchTimeoutRef.current = null;
                  }
                  
                  // Remove all highlights
                  document.querySelectorAll('[draggable="true"]').forEach(el => {
                    el.classList.remove('bg-emerald-50', 'draggable-highlight', 'opacity-50', 'bg-gray-100', 'draggable-background');
                  });
                  
                  setDraggedActivity(null);
                }}
                data-key={`order-${activity}`}
              >
                <button
                  className="p-1 rounded-full hover:bg-gray-100 hover-background cursor-grab active:cursor-grabbing mr-2 activity-dropdown-item-drag-button"
                  onMouseDown={(e) => {
                    // Prevent dropdown from closing when starting drag
                    e.stopPropagation();
                  }}
                  aria-label={`${t('Drag to reorder')} ${activityDisplayNames[activity]}`}
                  title={t('Drag to reorder')}
                >
                  <ArrowDownUp className="h-4 w-4 text-gray-500 icon-text" aria-hidden="true" />
                </button>
                <DropdownMenuItem
                  ref={(el) => { moveButtonRefs.current[`${activity}:up`] = el; }}
                  className="p-1 my-0 rounded-full hover:bg-gray-100 focus:bg-gray-100 hover-background mr-1 data-[disabled]:opacity-40 data-[disabled]:pointer-events-auto data-[disabled]:hover:bg-transparent data-[disabled]:focus:bg-transparent activity-dropdown-item-move-button"
                  disabled={index === 0}
                  onSelect={(e) => {
                    // preventDefault keeps the menu open so reordering can continue
                    e.preventDefault();
                    pendingMoveFocusRef.current = `${activity}:up`;
                    moveActivityUp(activity);
                  }}
                  aria-label={t('Move up') + ' ' + activityDisplayNames[activity]}
                  title={t('Move up')}
                >
                  <ChevronUp className="h-4 w-4 text-gray-500 icon-text" aria-hidden="true" />
                </DropdownMenuItem>
                <DropdownMenuItem
                  ref={(el) => { moveButtonRefs.current[`${activity}:down`] = el; }}
                  className="p-1 my-0 rounded-full hover:bg-gray-100 focus:bg-gray-100 hover-background mr-2 data-[disabled]:opacity-40 data-[disabled]:pointer-events-auto data-[disabled]:hover:bg-transparent data-[disabled]:focus:bg-transparent activity-dropdown-item-move-button"
                  disabled={index === activityOrder.length - 1}
                  onSelect={(e) => {
                    // preventDefault keeps the menu open so reordering can continue
                    e.preventDefault();
                    pendingMoveFocusRef.current = `${activity}:down`;
                    moveActivityDown(activity);
                  }}
                  aria-label={t('Move down') + ' ' + activityDisplayNames[activity]}
                  title={t('Move down')}
                >
                  <ChevronDown className="h-4 w-4 text-gray-500 icon-text" aria-hidden="true" />
                </DropdownMenuItem>
                <DropdownMenuCheckboxItem
                  checked={visibleActivities.has(activity)}
                  onCheckedChange={() => toggleActivity(activity)}
                  className="flex-grow"
                >
                  {activityDisplayNames[activity]}
                </DropdownMenuCheckboxItem>
              </div>
            ))}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      </div>
    </div>
  );
}
