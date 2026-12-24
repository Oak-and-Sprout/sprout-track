import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Moon,
  Sun,
  PillBottle,
  Pill,
  Edit,
  Bath,
  LampWallDown,
  Trophy,
  Ruler,
  Icon,
  Eye,
  EyeOff,
  Baby,
  Syringe,
  Camera,
  Apple,
  CupSoda
} from 'lucide-react';
import { diaper, bottleBaby } from '@lucide/lab';
import { Button } from '@/src/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/src/components/ui/popover';
import { Calendar as CalendarComponent } from '@/src/components/ui/calendar';
import { FilterType } from '../types';
import { ActivityType } from '../types';
import TimelineV2Heatmap from './TimelineV2Heatmap';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { formatDateLong } from '@/src/utils/dateFormat';
import { convertVolume } from '@/src/utils/unit-conversion';
import { aggregateFeedStats } from '@/src/utils/feedStatsUtils';
import { formatAmountsByUnit } from '@/src/utils/foodLogUtils';
import { useUnit } from '@/src/hooks/useUnit';
import { fetchPhotosEnabled } from '@/src/utils/photoClientApi';
import { countUniquePhotoIds } from '@/src/utils/photoUtils';
import { isDirtyDiaper, isWetDiaper } from '@/src/utils/diaperStats';
import { formatAmount } from '@/src/utils/formatAmount';
import { isDrinkActivity, roundVolume, sumDrinks } from '@/src/utils/drinkLog';

import './TimelineV2DailyStats.css';

interface TimelineV2DailyStatsProps {
  activities: ActivityType[];
  /** Activities from the surrounding days too, so breast-feed sessions that span midnight group correctly. Falls back to activities. */
  windowActivities?: ActivityType[];
  heatmapActivities: ActivityType[];
  date: Date;
  isLoading?: boolean;
  activeFilter: FilterType;
  onDateChange: (days: number) => void;
  onDateSelection: (date: Date) => void;
  onFilterChange: (filter: FilterType) => void;
   isHeatmapVisible: boolean;
   onHeatmapToggle: () => void;
   breastMilkBalance?: string;
   defaultBottleUnit?: string;
   enableBreastMilkTracking?: boolean;
}

interface StatTile {
  filter: FilterType;
  label: string;
  value: string;
  icon: React.ReactNode;
  bgColor: string;
  iconColor: string;
  borderColor: string;
  bgActiveColor: string;
  /** Overrides the default filter-toggle behavior when the tile is tapped (e.g. navigating away). */
  onClick?: () => void;
}

const TimelineV2DailyStats: React.FC<TimelineV2DailyStatsProps> = ({
  activities,
  windowActivities,
  heatmapActivities,
  date,
  isLoading = false,
  activeFilter,
  onDateChange,
  onDateSelection,
  onFilterChange,
  isHeatmapVisible,
  onHeatmapToggle,
  breastMilkBalance,
  defaultBottleUnit,
  enableBreastMilkTracking = true
}) => {
  const { t } = useLocalization();
  const { unitSymbol } = useUnit();
  const { dateFormat } = useTimezone();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [photosEnabled, setPhotosEnabled] = useState(false);
  const [portalReady, setPortalReady] = useState(false);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    fetchPhotosEnabled().then(setPhotosEnabled);
  }, []);

  // Helper function to format minutes into hours and minutes
  const formatMinutes = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours}h ${mins}${t('min')}`;
  };

  // Calculate stats and create dynamic tiles
  const statTiles = useMemo(() => {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);
    
    let totalSleepMinutes = 0;
    let wetCount = 0;
    let dirtyCount = 0;
    let poopCount = 0;
    const preferredUnit = defaultBottleUnit || 'OZ';
    const medicineStats: Record<string, { count: number, total: number, unit: string }> = {};
    const supplementStats: Record<string, { count: number, total: number, unit: string }> = {};
    let noteCount = 0;
    let bathCount = 0;
    let pumpCount = 0;
    let pumpTotal = 0;
    let milestoneCount = 0;
    let measurementCount = 0;
    let playCount = 0;
    let totalPlayMinutes = 0;
    let vaccineCount = 0;
    let awakeMinutes = 0;

    const PLAY_TYPES = ['TUMMY_TIME', 'INDOOR_PLAY', 'OUTDOOR_PLAY', 'WALK', 'CUSTOM'];

    activities.forEach(activity => {
      // Food logs (issue #203) - counted by aggregateFeedStats as solids
      if ('foodId' in activity) {
        return; // Skip further checks for this activity
      }

      // Play activities - check before sleep since both have duration, startTime, type
      if ('activities' in activity && 'type' in activity && PLAY_TYPES.includes((activity as any).type)) {
        const time = new Date((activity as any).startTime);
        if (time >= startOfDay && time <= endOfDay) {
          playCount++;
          if ((activity as any).duration) {
            totalPlayMinutes += (activity as any).duration;
          }
        }
        return; // Skip further checks for this activity
      }

      // Sleep activities (exclude pump activities which also have duration and startTime)
      if ('duration' in activity && 'startTime' in activity &&
          'type' in activity && // Sleep activities have type (NAP or NIGHT_SLEEP)
          !('leftAmount' in activity || 'rightAmount' in activity)) { // Exclude pump activities
        const startTime = new Date(activity.startTime);
        const endTime = 'endTime' in activity && activity.endTime ? new Date(activity.endTime) : null;
        
        if (endTime) {
          const overlapStart = Math.max(startTime.getTime(), startOfDay.getTime());
          const overlapEnd = Math.min(endTime.getTime(), endOfDay.getTime());
          
          if (overlapEnd > overlapStart) {
            const overlapMinutes = Math.floor((overlapEnd - overlapStart) / (1000 * 60));
            totalSleepMinutes += overlapMinutes;
          }
        }
      }
      
      // Diaper activities
      if ('condition' in activity && 'type' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          // Count wet and dirty diapers. BOTH counts as both; DRY as neither.
          if (isWetDiaper(activity.type)) {
            wetCount++;
          }
          if (isDirtyDiaper(activity.type)) {
            dirtyCount++;
            poopCount++;
          }
        }
      }
      
      // Medicine and supplement activities
      if ('doseAmount' in activity && 'medicineId' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          // Determine if supplement
          const isSupplement = 'medicine' in activity && activity.medicine && typeof activity.medicine === 'object' && 'isSupplement' in activity.medicine && (activity.medicine as any).isSupplement;
          const targetStats = isSupplement ? supplementStats : medicineStats;

          // Get medicine/supplement name
          let medicineName = t('unknown');
          if ('medicine' in activity && activity.medicine && typeof activity.medicine === 'object' && 'name' in activity.medicine) {
            medicineName = (activity.medicine as { name?: string }).name || medicineName;
          }

          // Initialize record if it doesn't exist
          if (!targetStats[medicineName]) {
            targetStats[medicineName] = {
              count: 0,
              total: 0,
              unit: unitSymbol(activity.unitAbbr)
            };
          }

          // Increment count and add to total
          targetStats[medicineName].count += 1;
          if (activity.doseAmount && typeof activity.doseAmount === 'number') {
            targetStats[medicineName].total += activity.doseAmount;
          }
        }
      }
      
      // Note activities
      if ('content' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          noteCount++;
        }
      }
      
      // Bath activities
      if ('soapUsed' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          bathCount++;
        }
      }
      
      // Pump activities
      if ('leftAmount' in activity || 'rightAmount' in activity) {
        let time: Date | null = null;
        if ('startTime' in activity && activity.startTime) {
          time = new Date(activity.startTime);
        } else if ('time' in activity && activity.time) {
          time = new Date(activity.time);
        }
        if (time && time >= startOfDay && time <= endOfDay) {
          pumpCount++;
          const total = (activity as any).totalAmount || 0;
          if (total > 0) {
            const entryUnit = (activity as any).unitAbbr || 'OZ';
            pumpTotal += convertVolume(total, entryUnit, preferredUnit);
          }
        }
      }
      
      // Vaccine activities
      if ('vaccineName' in activity) {
        const time = new Date((activity as any).time);
        if (time >= startOfDay && time <= endOfDay) {
          vaccineCount++;
        }
        return;
      }

      // Milestone activities
      if ('title' in activity && 'category' in activity) {
        const activityDate = new Date(activity.date);
        if (activityDate >= startOfDay && activityDate <= endOfDay) {
          milestoneCount++;
        }
      }
      
      // Measurement activities
      if ('value' in activity && 'unit' in activity) {
        const activityDate = new Date(activity.date);
        if (activityDate >= startOfDay && activityDate <= endOfDay) {
          measurementCount++;
        }
      }
    });

    const drinkTotals = sumDrinks(
      activities.filter(isDrinkActivity).filter(({ time }) => new Date(time) >= startOfDay && new Date(time) <= endOfDay),
      preferredUnit
    );

    // Feed stats: bottle + breast (grouped into nursing sessions, issue #198)
    // counted together, solids counted separately (issue #207).
    const feedStats = aggregateFeedStats(activities, windowActivities, startOfDay, endOfDay, preferredUnit);

    // Check for active sleep (sleep without endTime)
    // Note: Must exclude pump activities which also have duration and startTime
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    
    const activeSleep = activities.find(activity => 
      'duration' in activity && 
      'startTime' in activity && 
      'type' in activity && // Sleep activities have type (NAP or NIGHT_SLEEP)
      !('leftAmount' in activity || 'rightAmount' in activity) && // Exclude pump activities
      !('endTime' in activity && activity.endTime) &&
      new Date(activity.startTime) >= startOfDay &&
      new Date(activity.startTime) <= endOfDay
    );

    if (activeSleep && 'startTime' in activeSleep && activeSleep.startTime) {
      const startTime = new Date(activeSleep.startTime);
      const endTime = isToday ? now : endOfDay;
      const activeSleepMinutes = Math.floor((endTime.getTime() - startTime.getTime()) / (1000 * 60));
      if (activeSleepMinutes > 0) {
        totalSleepMinutes += activeSleepMinutes;
      }
    }

    // Calculate awake time (elapsed time since start of day - sleep time)
    const referenceTime = isToday ? now : endOfDay;
    
    const elapsedMinutes = Math.floor((referenceTime.getTime() - startOfDay.getTime()) / (1000 * 60));
    awakeMinutes = Math.max(0, elapsedMinutes - totalSleepMinutes);

    // Photos today - unique photo ids across the day's activities (standalone
    // photo-log entries plus photos attached to other activity types), deduped by id
    const photosTodayCount = countUniquePhotoIds(activities as { photos?: { id: string }[] }[]);

    const tiles: StatTile[] = [];

    // Awake Time tile - always first
    if (awakeMinutes > 0) {
      tiles.push({
        filter: null,
        label: t('Awake Time'),
        value: formatMinutes(awakeMinutes),
        icon: <Sun className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-amber-600',
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Sleep tile
    if (totalSleepMinutes > 0) {
      tiles.push({
        filter: 'sleep',
        label: t('Total Sleep'),
        value: formatMinutes(totalSleepMinutes),
        icon: <Moon className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#9ca3af]', // gray-400 - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Feeds tile (bottle and breast)
    if (feedStats.milkFeedCount > 0) {
      // Format bottle feed amounts
      const formattedBottleAmounts = feedStats.bottleFeedTotal > 0
        ? `${Math.round(feedStats.bottleFeedTotal * 100) / 100} ${preferredUnit.toLowerCase()}`
        : '';

      // Format breast feed amounts separately for left and right
      const breastFeedParts: string[] = [];
      if (feedStats.leftBreastMinutes > 0 && feedStats.rightBreastMinutes > 0) {
        breastFeedParts.push(`${t('L:')} ${formatMinutes(feedStats.leftBreastMinutes)}`);
        breastFeedParts.push(`${t('R:')} ${formatMinutes(feedStats.rightBreastMinutes)}`);
      } else if (feedStats.leftBreastMinutes > 0) {
        breastFeedParts.push(`${t('Left:')} ${formatMinutes(feedStats.leftBreastMinutes)}`);
      } else if (feedStats.rightBreastMinutes > 0) {
        breastFeedParts.push(`${t('Right:')} ${formatMinutes(feedStats.rightBreastMinutes)}`);
      }
      const formattedBreastFeed = breastFeedParts.length > 0 ? breastFeedParts.join(', ') : '';

      // Build combined label
      const labelParts: string[] = [];
      if (formattedBottleAmounts) {
        labelParts.push(formattedBottleAmounts);
      }
      if (formattedBreastFeed) {
        labelParts.push(formattedBreastFeed);
      }

      const combinedLabel = labelParts.length > 0
        ? labelParts.join(' • ')
        : t('Feeds');

      tiles.push({
        filter: 'feed',
        label: combinedLabel,
        value: feedStats.milkFeedCount.toString(),
        icon: <Icon iconNode={bottleBaby} className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#7dd3fc]', // sky-300 - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Foods tile (issues #203/#207): food logs are the single source of truth
    // for solids eating, so this replaces the former separate Solids tile
    if (feedStats.solidsCount > 0) {
      const formattedSolidsAmounts = formatAmountsByUnit(feedStats.solidsAmounts);

      tiles.push({
        filter: 'food',
        label: formattedSolidsAmounts || t('Foods'),
        value: feedStats.solidsCount.toString(),
        icon: <Apple className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#BBD444]', // matches food timeline entries
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Drinks tile (issue #332): kept apart from the milk total in the feed tile
    if (drinkTotals.count > 0) {
      tiles.push({
        filter: 'drink',
        label: drinkTotals.amount > 0 ? `${t('Drinks')}: ${roundVolume(drinkTotals.amount, preferredUnit)} ${unitSymbol(preferredUnit)}` : t('Drinks'),
        value: drinkTotals.count.toString(),
        icon: <CupSoda className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#06b6d4]', // cyan-500 - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Wet diaper tile
    if (wetCount > 0) {
      tiles.push({
        filter: 'diaper',
        label: t('Wet Diapers'),
        value: wetCount.toString(),
        icon: <Icon iconNode={diaper} className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#0d9488]', // teal-600 (green) - matches timeline for wet
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Poop tile
    if (poopCount > 0) {
      tiles.push({
        filter: 'poop',
        label: t('Poops'),
        value: poopCount.toString(),
        icon: <Icon iconNode={diaper} className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-amber-700', // amber-700 for poops
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Medicine tiles
    const medicineEntries = Object.entries(medicineStats).filter(([_, stats]) => stats.count > 0);
    if (medicineEntries.length > 0) {
      if (medicineEntries.length === 1) {
        const [medicineName, stats] = medicineEntries[0];
        tiles.push({
          filter: 'medicine',
          label: `${medicineName}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`,
          value: stats.count.toString(),
          icon: <PillBottle className="h-full w-full" aria-hidden="true" />,
          bgColor: 'bg-gray-50',
          iconColor: 'text-[#43B755]', // green - matches timeline
          borderColor: 'border-gray-500',
          bgActiveColor: 'bg-gray-100'
        });
      } else {
        const totalCount = medicineEntries.reduce((sum, [_, stats]) => sum + stats.count, 0);
        const label = medicineEntries
          .map(([name, stats]) => `${name}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`)
          .join(', ');
        tiles.push({
          filter: 'medicine',
          label: label,
          value: totalCount.toString(),
          icon: <PillBottle className="h-full w-full" aria-hidden="true" />,
          bgColor: 'bg-gray-50',
          iconColor: 'text-[#43B755]', // green - matches timeline
          borderColor: 'border-gray-500',
          bgActiveColor: 'bg-gray-100'
        });
      }
    }

    // Supplement tiles
    const supplementEntries = Object.entries(supplementStats).filter(([_, stats]) => stats.count > 0);
    if (supplementEntries.length > 0) {
      if (supplementEntries.length === 1) {
        const [supplementName, stats] = supplementEntries[0];
        tiles.push({
          filter: 'medicine',
          label: `${supplementName}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`,
          value: stats.count.toString(),
          icon: <Pill className="h-full w-full" aria-hidden="true" />,
          bgColor: 'bg-gray-50',
          iconColor: 'text-[#43B755]', // green - matches timeline
          borderColor: 'border-gray-500',
          bgActiveColor: 'bg-gray-100'
        });
      } else {
        const totalCount = supplementEntries.reduce((sum, [_, stats]) => sum + stats.count, 0);
        const label = supplementEntries
          .map(([name, stats]) => `${name}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`)
          .join(', ');
        tiles.push({
          filter: 'medicine',
          label: label,
          value: totalCount.toString(),
          icon: <Pill className="h-full w-full" aria-hidden="true" />,
          bgColor: 'bg-gray-50',
          iconColor: 'text-[#43B755]', // green - matches timeline
          borderColor: 'border-gray-500',
          bgActiveColor: 'bg-gray-100'
        });
      }
    }

    // Note tile
    if (noteCount > 0) {
      tiles.push({
        filter: 'note',
        label: t('Notes'),
        value: noteCount.toString(),
        icon: <Edit className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#fef08a]', // yellow-200 - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Bath tile
    if (bathCount > 0) {
      tiles.push({
        filter: 'bath',
        label: t('Baths'),
        value: bathCount.toString(),
        icon: <Bath className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#fb923c]', // orange-400 - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Pump tile
    if (pumpCount > 0) {
      const formattedPumpAmounts = pumpTotal > 0
        ? `${Math.round(pumpTotal * 100) / 100} ${preferredUnit.toLowerCase()}`
        : '';
      tiles.push({
        filter: 'pump',
        label: formattedPumpAmounts || t('Pump'),
        value: pumpCount.toString(),
        icon: <LampWallDown className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#c084fc]', // purple-400 - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Breast milk stored balance tile (only when tracking is enabled)
    if (breastMilkBalance && enableBreastMilkTracking !== false) {
      tiles.push({
        filter: null,
        label: t('Breast Milk Stored'),
        value: breastMilkBalance,
        icon: <LampWallDown className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#c084fc]', // purple-400 - matches pump
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Vaccine tile
    if (vaccineCount > 0) {
      tiles.push({
        filter: 'vaccine',
        label: t('Vaccines'),
        value: vaccineCount.toString(),
        icon: <Syringe className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#EF4444]',
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Milestone tile
    if (milestoneCount > 0) {
      tiles.push({
        filter: 'milestone',
        label: t('Milestones'),
        value: milestoneCount.toString(),
        icon: <Trophy className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#4875EC]', // blue - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Measurement tile
    if (measurementCount > 0) {
      tiles.push({
        filter: 'measurement',
        label: t('Measurements'),
        value: measurementCount.toString(),
        icon: <Ruler className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#EA6A5E]', // red - matches timeline
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Play/Activity tile
    if (playCount > 0) {
      const playLabel = totalPlayMinutes > 0 ? formatMinutes(totalPlayMinutes) : t('Play Time');
      tiles.push({
        filter: 'play',
        label: playLabel,
        value: playCount.toString(),
        icon: <Baby className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#F3C4A2]', // peach - matches play activity
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    // Photos Today tile - only shown when the deployment has photos enabled
    if (photosEnabled && photosTodayCount > 0) {
      tiles.push({
        filter: 'photo',
        label: t('Photos Today'),
        value: photosTodayCount.toString(),
        icon: <Camera className="h-full w-full" aria-hidden="true" />,
        bgColor: 'bg-gray-50',
        iconColor: 'text-[#e11d48]', // rose - matches photo timeline entries
        borderColor: 'border-gray-500',
        bgActiveColor: 'bg-gray-100'
      });
    }

    return tiles;
  }, [activities, windowActivities, date, t, photosEnabled]);

  const formatDateDisplay = (date: Date): string => {
    return formatDateLong(date, dateFormat);
  };

  return (
    <section aria-label={t('Daily Summary')} className="overflow-hidden border-0 bg-white timeline-v2-daily-stats relative z-10">
      <div className="px-5 py-1 relative z-10">
        {/* Date Navigation Header */}
        <div className="flex items-center justify-center mb-2">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onDateChange(-1)}
              className="h-8 w-8 text-gray-700 hover:bg-gray-100"
              aria-label={t('Previous day')}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="sm"
                  className="h-8 px-3 text-sm font-medium text-gray-800 hover:bg-gray-100 min-w-[140px]"
                >
                  {formatDateDisplay(date)}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="p-0 w-auto" align="start">
                <CalendarComponent
                  selected={date}
                  onSelect={(selectedDate) => {
                    if (selectedDate) {
                      selectedDate.setHours(0, 0, 0, 0);
                      onDateSelection(selectedDate);
                      setCalendarOpen(false);
                    }
                  }}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
            
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onDateChange(1)}
              className="h-8 w-8 text-gray-700 hover:bg-gray-100"
              aria-label={t('Next day')}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {/* Daily Summary Title with Collapse Toggle + Heatmap Toggle */}
        <div className="flex items-center justify-between mb-1">
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="flex items-center gap-3 text-sm font-medium text-gray-600 hover:text-gray-800 transition-colors"
            aria-label={isCollapsed ? t('Expand daily summary') : t('Collapse daily summary')}
          >
            <span>{t('Daily Summary')}</span>
            {isCollapsed ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <div className="flex items-center gap-2">
            {/* Mobile toggle */}
            <button
              type="button"
              className="text-xs inline-flex md:hidden items-center gap-1 text-teal-600 hover:text-teal-700"
              onClick={onHeatmapToggle}
            >
              {isHeatmapVisible ? (
                <>
                  <EyeOff className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Hide heatmap')}</span>
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Show heatmap')}</span>
                </>
              )}
            </button>

            {/* Desktop toggle */}
            <button
              type="button"
              className="ml-2 text-xs hidden md:inline-flex items-center gap-1 text-teal-600 hover:text-teal-700 underline underline-offset-2"
              onClick={onHeatmapToggle}
            >
              {isHeatmapVisible ? (
                <>
                  <EyeOff className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Hide heatmap')}</span>
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Show heatmap')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Stats Grid */}
        {!isCollapsed && (
          <>
            {statTiles.length > 0 ? (
              <div className="flex flex-wrap gap-0.5">
                {statTiles.map((tile, index) => (
                  <button
                    key={tile.filter ? `${tile.filter}-${tile.label.toLowerCase().replace(/\s+/g, '-')}` : tile.label.toLowerCase().replace(/\s+/g, '-')}
                    onClick={() => {
                      if (tile.onClick) {
                        tile.onClick();
                        return;
                      }
                      // Only allow filtering if it's not the awake time tile
                      if (tile.filter !== null) {
                        onFilterChange(tile.filter === activeFilter ? null : tile.filter);
                      }
                    }}
                    className={`relative rounded-xl text-left transition-all duration-200 overflow-hidden ${
                      // Never show awake time tile as selected, only show selected state for filterable/clickable tiles
                      tile.filter !== null && activeFilter === tile.filter
                        ? 'bg-gray-100 cursor-pointer scale-105'
                        : tile.filter !== null || tile.onClick
                        ? 'bg-transparent cursor-pointer'
                        : 'bg-transparent cursor-default'
                    }`}
                  >
                    {/* Horizontal layout: icon left, text right */}
                    <div className="flex items-center gap-2.5 px-2 py-1">
                      {/* Icon */}
                      <div className={`flex-shrink-0 ${tile.iconColor}`}>
                        <div className="w-5 h-5">
                          {tile.icon}
                        </div>
                      </div>
                      
                      {/* Content */}
                      <div className="flex flex-col min-w-0">
                        <div className="text-base font-bold text-gray-800 leading-tight">{tile.value}</div>
                        <div className="text-xs text-gray-600 font-medium leading-tight">{tile.label}</div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-sm text-gray-500 text-center py-4">
                {t('No activities recorded for this day')}
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile heatmap slide-out panel — portaled so header/tiles cannot cover it */}
      {portalReady && createPortal(
        <div className="fixed inset-0 z-[90] md:hidden pointer-events-none">
          <div
            className={`absolute inset-0 bg-black/40 touch-none transition-opacity duration-300 ${
              isHeatmapVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
            onClick={onHeatmapToggle}
          />
          <div
            className={`
              fixed inset-y-0 w-24 bg-white shadow-xl flex flex-col
              transition-[right] duration-300
              timeline-v2-heatmap-panel
              ${isHeatmapVisible ? 'right-0 pointer-events-auto' : '-right-24 pointer-events-none'}
            `}
          >
            <div className="flex justify-end px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] mb-2 shrink-0">
              <button
                type="button"
                className="text-xs inline-flex items-center gap-1 text-teal-600 hover:text-teal-700 underline underline-offset-2"
                onClick={onHeatmapToggle}
              >
                <EyeOff className="h-3 w-3" aria-hidden="true" />
                <span>{t('Hide')}</span>
              </button>
            </div>
            <div className="flex-1 min-h-0 px-1 py-2 pb-[env(safe-area-inset-bottom)]">
              <TimelineV2Heatmap
                activities={heatmapActivities}
                selectedDate={date}
                isVisible={isHeatmapVisible}
              />
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
};

export default TimelineV2DailyStats;
