'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { cn } from '@/src/lib/utils';
import { medicineFormStyles as styles } from './medicine-form.styles';
import { ActiveDosesTabProps, MedicineLogWithDetails } from './medicine-form.types';
import { PillBottle, Pill, Clock, AlertCircle, Loader2, ChevronDown, Phone, Mail, Plus } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { useTimezone } from '@/app/context/timezone';
import { formatDateTimeDisplay } from '@/src/utils/dateFormat';
import { useLocalization } from '@/src/context/localization';
import { useUnit } from '@/src/hooks/useUnit';
import { formatAmount } from '@/src/utils/formatAmount';
import { nextDose } from '@/app/api/hooks/v1/dose-min-time';

// Contact interface
interface Contact {
  id: string;
  name: string;
  role: string;
  phone?: string;
  email?: string;
}

// Enhanced ActiveDose interface
interface ActiveDose {
  id: string;
  medicineName: string;
  doseAmount: number;
  unit: string;
  time: string;
  nextDoseTime?: string;
  isSafe: boolean;
  minutesRemaining?: number;
  totalIn24Hours: number;
  doseMinTime: string;
  hasRecentDoses: boolean; // Track if there are doses in the last 24 hours
  contacts?: Contact[]; // Add contacts to the ActiveDose interface
}

/**
 * ActiveDosesTab Component
 * 
 * Displays active medicine doses for a baby with countdown timers
 * showing when the next dose is safe to administer.
 */
// Supplement log entry for today's supplements display
interface TodaySupplement {
  id: string;
  supplementName: string;
  doseAmount: number;
  unit: string;
  time: string;
}

const ActiveDosesTab: React.FC<ActiveDosesTabProps> = ({ babyId, refreshData, onGiveMedicine, onGiveSupplement, refreshTrigger }) => {
  const { t } = useLocalization();
  const { unitSymbol } = useUnit();
  const { formatDate, dateFormat, timeFormat } = useTimezone();
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeDoses, setActiveDoses] = useState<ActiveDose[]>([]);
  const [todaySupplements, setTodaySupplements] = useState<TodaySupplement[]>([]);
  const [expandedContacts, setExpandedContacts] = useState<Record<string, boolean>>({});
  
  // Toggle contact visibility for a specific dose
  const toggleContacts = useCallback((doseId: string) => {
    setExpandedContacts(prev => ({
      ...prev,
      [doseId]: !prev[doseId]
    }));
  }, []);
  
  // Function to process medicine logs into active doses
  const createActiveDoses = useCallback((logs: MedicineLogWithDetails[] | null): ActiveDose[] => {
    const doses: ActiveDose[] = [];
    
    // Return empty array if logs is null or not an array
    if (!logs || !Array.isArray(logs) || logs.length === 0) {
      return doses;
    }

    // Filter out supplement logs - only process medicines
    const medicineOnlyLogs = logs.filter(log => !log.medicine?.isSupplement);
    if (medicineOnlyLogs.length === 0) {
      return doses;
    }

    const now = new Date();
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Group logs by medicine
    const medicineGroups = medicineOnlyLogs.reduce((groups, log) => {
      const key = log.medicine.id;
      if (!groups[key]) groups[key] = [];
      groups[key].push(log);
      return groups;
    }, {} as Record<string, MedicineLogWithDetails[]>);
    
    // Process each medicine group
    Object.values(medicineGroups).forEach((medicineGroup: MedicineLogWithDetails[]) => {
      if (!medicineGroup.length) return;
      
      // Sort by time, most recent first
      medicineGroup.sort((a: MedicineLogWithDetails, b: MedicineLogWithDetails) => 
        new Date(b.time).getTime() - new Date(a.time).getTime()
      );
      
      const latestLog = medicineGroup[0];
      const medicine = latestLog.medicine;
      
      // Calculate if it's safe to give another dose
      const doseMinTime = medicine.doseMinTime || "00:00:30"; // Display default when not specified
      const next = nextDose(medicine.doseMinTime, new Date(latestLog.time), now);
      const isSafe = !next || next.minutesRemaining === 0;
      const nextDoseTime = next ? next.nextDoseAllowedAt.toISOString() : "";
      const minutesRemaining = next ? next.minutesRemaining : 0;
      
      // Calculate total amount given in last 24 hours
      const logsIn24Hours = medicineGroup.filter(log => 
        new Date(log.time).getTime() >= twentyFourHoursAgo.getTime()
      );
      
      const totalIn24Hours = logsIn24Hours.reduce((sum, log) => sum + log.doseAmount, 0);
      const hasRecentDoses = logsIn24Hours.length > 0;
      
      // Extract contacts from medicine if available
      const contacts = medicine.contacts?.map(c => {
        // Create a contact object with the available fields
        const contact: Contact = {
          id: c.contact.id,
          name: c.contact.name,
          role: c.contact.role
        };
        
        // Add optional fields if they exist in the API response
        if ('phone' in c.contact) {
          contact.phone = (c.contact as any).phone;
        }
        
        if ('email' in c.contact) {
          contact.email = (c.contact as any).email;
        }
        
        return contact;
      }) || [];
      
      // Add to active doses
      doses.push({
        id: latestLog.id,
        medicineName: latestLog.medicine.name,
        doseAmount: latestLog.doseAmount,
        unit: unitSymbol(latestLog.unit?.unitAbbr || latestLog.medicine.unit?.unitAbbr),
        time: typeof latestLog.time === 'string' ? latestLog.time : new Date(latestLog.time).toISOString(),
        nextDoseTime: nextDoseTime || "",
        isSafe,
        minutesRemaining, // Always include the minutes remaining, even if it's safe
        totalIn24Hours,
        doseMinTime,
        hasRecentDoses,
        contacts: contacts.length > 0 ? contacts : undefined
      });
    });
    
    return doses;
  }, []);
  
  // Process today's supplement logs
  const createTodaySupplements = useCallback((logs: MedicineLogWithDetails[] | null): TodaySupplement[] => {
    if (!logs || !Array.isArray(logs) || logs.length === 0) return [];

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // Filter to supplement logs from today
    const supplementLogs = logs.filter(log =>
      log.medicine?.isSupplement && new Date(log.time).getTime() >= startOfToday.getTime()
    );

    // Group by medicine, take most recent per supplement
    const supplementGroups = supplementLogs.reduce((groups, log) => {
      const key = log.medicine.id;
      if (!groups[key]) groups[key] = [];
      groups[key].push(log);
      return groups;
    }, {} as Record<string, MedicineLogWithDetails[]>);

    return Object.values(supplementGroups).map((group) => {
      // Sort by time, most recent first
      group.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
      const latest = group[0];
      return {
        id: latest.id,
        supplementName: latest.medicine.name,
        doseAmount: latest.doseAmount,
        unit: unitSymbol(latest.unit?.unitAbbr || latest.medicine.unit?.unitAbbr),
        time: typeof latest.time === 'string' ? latest.time : new Date(latest.time).toISOString(),
      };
    });
  }, []);

  // Fetch active doses data
  const fetchActiveDoses = useCallback(async () => {
    if (!babyId) return;
    
    try {
      setIsLoading(true);
      
      // Calculate date 60 days ago for filtering
      const sixtyDaysAgo = new Date();
      sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
      
      const authToken = localStorage.getItem('authToken');
      // Fetch medicine logs for this baby from the last 60 days
      const url = `/api/medicine-log?babyId=${babyId}&startDate=${sixtyDaysAgo.toISOString()}`;
      const response = await fetch(url, {
        headers: { 'Authorization': `Bearer ${authToken}` },
      });
      
      if (!response.ok) {
        throw new Error(t('Failed to fetch active doses'));
      }
      
      const data = await response.json();
      // Check if data is in the expected format
      const logsData = data.data || data;
      const allLogs = Array.isArray(logsData) ? logsData : [];
      const processedDoses = createActiveDoses(allLogs);
      const processedSupplements = createTodaySupplements(allLogs);

      setActiveDoses(processedDoses);
      setTodaySupplements(processedSupplements);
    } catch (error) {
      console.error('Error fetching active doses:', error);
      setError(t('Failed to load active doses'));
    } finally {
      setIsLoading(false);
    }
  }, [babyId, createActiveDoses, createTodaySupplements]);
  
  // Set up interval to refresh countdown timers
  useEffect(() => {
    // Initial fetch
    fetchActiveDoses();
    
    // Set up timer to update every minute
    const timer = setInterval(() => {
      if (activeDoses.some(dose => !dose.isSafe)) {
        fetchActiveDoses();
      }
    }, 60000); // 1 minute
    
    return () => clearInterval(timer);
  }, [babyId, fetchActiveDoses]);
  
  // Listen for external refresh requests (e.g., after GiveMedicineForm success)
  useEffect(() => {
    if (refreshTrigger !== undefined && refreshTrigger > 0) {
      fetchActiveDoses();
    }
  }, [refreshTrigger, fetchActiveDoses]);
  
  // Refresh data when requested
  const handleRefresh = useCallback(() => {
    fetchActiveDoses();
  }, [fetchActiveDoses]);
  
  // Format time remaining for display
  const formatTimeRemaining = (minutes: number, isSafe: boolean): string => {
    // Only show "Safe to administer" if it's safe AND there's no time remaining
    if (isSafe && minutes <= 0) return t('Safe to administer');
    
    const days = Math.floor(minutes / (24 * 60));
    const hours = Math.floor((minutes % (24 * 60)) / 60);
    const mins = Math.floor(minutes % 60);
    
    if (days > 0) {
      return `${days}d ${hours}h ${mins}m ${t('remaining')}`;
    } else if (hours > 0) {
      return `${hours}h ${mins}m ${t('remaining')}`;
    }
    return `${mins}m ${t('remaining')}`;
  };
  

  
  return (
    <div className={cn(styles.tabContent, "medicine-form-tab-content")}>
      {/* Give Medicine / Give Supplement Buttons */}
      <div className="mb-4 flex gap-2">
        <Button
          onClick={onGiveMedicine}
          className="flex-1"
          disabled={!babyId}
        >
          <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
          {t('Give Medicine')}
        </Button>
        <Button
          onClick={onGiveSupplement}
          className="flex-1"
          variant="outline"
          disabled={!babyId}
        >
          <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
          {t('Give Supplement')}
        </Button>
      </div>
      
      {/* Loading state */}
      {isLoading && (
        <div className={cn(styles.loadingContainer, "medicine-form-loading-container")}>
          <Loader2 className="h-8 w-8 animate-spin text-teal-600" aria-hidden="true" />
          <p className="mt-2 text-gray-600">{t('Loading active doses...')}</p>
        </div>
      )}
      
      {/* Error state */}
      {error && (
        <div className={cn(styles.errorContainer, "medicine-form-error-container")}>
          <AlertCircle className="h-8 w-8 text-red-500" aria-hidden="true" />
          <p className="mt-2 text-red-500">{error}</p>
          <Button 
            variant="outline" 
            onClick={fetchActiveDoses} 
            className="mt-2"
          >
            {t('Retry')}
          </Button>
        </div>
      )}
      
      {/* Active Doses & Today's Supplements Sections */}
      {!isLoading && !error && (
        <>
          {/* Active Doses Section */}
          <div>
            <h3 className={cn(styles.manageMedicinesTitle, "medicine-form-manage-medicines-title mb-3")}>
              {t('Active Doses')}
            </h3>
            {activeDoses.length === 0 ? (
              <div className={cn(styles.emptyState, "medicine-form-empty-state")}>
                <PillBottle className="h-12 w-12 mx-auto mb-2 text-gray-400" aria-hidden="true" />
                <p>{t('No medicine doses in the last 60 days')}</p>
              </div>
            ) : (
              <div className={cn(styles.activeDosesContainer, "medicine-form-active-doses-container")}>
                {activeDoses.map((dose) => (
                  <div key={dose.id} className={cn(
                    styles.doseCard,
                    "medicine-form-dose-card"
                  )}>
                    <div className={cn(styles.doseHeader, "medicine-form-dose-header")}>
                      <div className="flex items-center">
                        <div className={cn(styles.iconContainer, "medicine-form-icon-container")}>
                          <PillBottle className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <h3 className={cn(styles.doseName, "medicine-form-dose-name ml-2")}>
                          {dose.medicineName}
                        </h3>
                      </div>
                      <span className={cn(styles.doseAmount, "medicine-form-dose-amount")}>
                        {dose.doseAmount} {dose.unit}
                      </span>
                    </div>

                    {dose.hasRecentDoses && (
                      <p className={cn(styles.doseTime, "medicine-form-dose-time")}>
                        {t('Last dose:')} {formatDate(dose.time)}
                      </p>
                    )}

                    <div className={cn(styles.doseInfo, "medicine-form-dose-info mt-3")}>
                      <div className="flex items-center">
                        <Clock className="h-4 w-4 mr-1 text-gray-500" aria-hidden="true" />
                        <span className={cn(
                          dose.isSafe ? styles.countdownSafe : styles.countdownWarning,
                          dose.isSafe ? "medicine-form-countdown-safe" : "medicine-form-countdown-warning"
                        )}>
                          {formatTimeRemaining(dose.minutesRemaining || 0, dose.isSafe)}
                        </span>
                      </div>
                    </div>

                    <div className={cn(styles.totalDose, "medicine-form-total-dose mt-2")}>
                      {dose.hasRecentDoses ? (
                        <>{t('Total in last 24h:')} {formatAmount(dose.totalIn24Hours)} {dose.unit}</>
                      ) : (
                        <>{t('Last Dose:')} {formatDateTimeDisplay(new Date(dose.time), dateFormat, timeFormat)} - {dose.doseAmount} {dose.unit}</>
                      )}
                    </div>

                    {/* Contacts Section */}
                    {dose.contacts && dose.contacts.length > 0 && (
                      <div className="mt-3 border-t border-gray-100 pt-2 dark:border-gray-700">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full justify-between py-2 px-0 text-sm font-medium text-gray-600 hover:text-teal-600 dark:text-gray-300 dark:hover:text-teal-400"
                          onClick={() => toggleContacts(dose.id)}
                        >
                          <span className="flex items-center gap-1">
                            <span className="font-medium">{t('Contact Information')}</span>
                            <span className="ml-1 rounded-full bg-teal-100 px-2 py-0.5 text-xs text-teal-800 dark:bg-teal-900 dark:text-teal-200">
                              {dose.contacts.length}
                            </span>
                          </span>
                          <ChevronDown aria-hidden="true" className={cn(
                            "h-4 w-4 text-gray-500 transition-transform duration-200 dark:text-gray-400",
                            expandedContacts[dose.id] && "rotate-180"
                          )} />
                        </Button>

                        {expandedContacts[dose.id] && (
                          <div className="space-y-3 pt-1 pb-2">
                            {dose.contacts.map(contact => (
                              <div key={contact.id} className="rounded-md bg-gray-50 p-2 dark:bg-gray-800">
                                <div className="font-medium text-gray-900 dark:text-gray-100">{contact.name}</div>
                                <div className="text-xs text-gray-500 dark:text-gray-400">{contact.role}</div>
                                <div className="mt-1 flex flex-row gap-4 text-xs">
                                  {contact.phone && (
                                    <div className="flex items-center">
                                      <Phone className="mr-1 h-3 w-3 text-gray-500 dark:text-gray-400" aria-hidden="true" />
                                      <a
                                        href={`tel:${contact.phone.replace(/\D/g, '')}`}
                                        className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 hover:underline"
                                      >
                                        {contact.phone}
                                      </a>
                                    </div>
                                  )}
                                  {contact.email && (
                                    <div className="flex items-center">
                                      <Mail className="mr-1 h-3 w-3 text-gray-500 dark:text-gray-400" aria-hidden="true" />
                                      <a
                                        href={`mailto:${contact.email}`}
                                        className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 hover:underline"
                                      >
                                        {contact.email}
                                      </a>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Today's Supplements Section */}
          <div className="mt-6">
            <h3 className={cn(styles.manageMedicinesTitle, "medicine-form-manage-medicines-title mb-3")}>
              {t("Today's Supplements")}
            </h3>
            {todaySupplements.length === 0 ? (
              <div className={cn(styles.emptyState, "medicine-form-empty-state")}>
                <Pill className="h-12 w-12 mx-auto mb-2 text-gray-400" aria-hidden="true" />
                <p>{t('No supplements given today')}</p>
              </div>
            ) : (
              <div className={cn(styles.activeDosesContainer, "medicine-form-active-doses-container")}>
                {todaySupplements.map((supplement) => (
                  <div key={supplement.id} className={cn(styles.doseCard, "medicine-form-dose-card")}>
                    <div className={cn(styles.doseHeader, "medicine-form-dose-header")}>
                      <div className="flex items-center">
                        <div className={cn(styles.iconContainer, "medicine-form-icon-container")}>
                          <Pill className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <h3 className={cn(styles.doseName, "medicine-form-dose-name ml-2")}>
                          {supplement.supplementName}
                        </h3>
                      </div>
                      <span className={cn(styles.doseAmount, "medicine-form-dose-amount")}>
                        {supplement.doseAmount} {supplement.unit}
                      </span>
                    </div>
                    <p className={cn(styles.doseTime, "medicine-form-dose-time")}>
                      {t('Last dose:')} {formatDate(supplement.time)}
                    </p>
                    <div className={cn(styles.totalDose, "medicine-form-total-dose mt-2")}>
                      {supplement.doseAmount} {supplement.unit}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default ActiveDosesTab;
