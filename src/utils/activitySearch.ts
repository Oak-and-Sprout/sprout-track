import { Settings } from '@prisma/client';
import { ActivityType } from '@/src/components/FullLogTimeline/full-log-timeline.types';
import { getActivityDescription } from '@/src/components/Timeline/utils';
import { drinkTypeLabel, isDrinkActivity } from '@/src/utils/drinkLog';

// Search function to check if activity matches search query
export const matchesActivitySearch = (activity: ActivityType, query: string, settings: Settings | null, t: (key: string) => string): boolean => {
  if (!query) return true;
  
  const searchLower = query.toLowerCase();

  // Cheap stored-value checks first; only build the description when they miss
  if (matchesStoredFields(activity, searchLower, t)) return true;

  // Check the localized text the row displays, not just the stored English values (issue #305),
  // minus its date/time: "mar", "30" or "pm" must not match a row because of when it was logged
  const { type, details } = getActivityDescription(activity, settings, t, false);
  return `${type} ${details}`.toLowerCase().includes(searchLower);
};

const matchesStoredFields = (activity: ActivityType, searchLower: string, t: (key: string) => string): boolean => {
  // Check common fields
  if (activity.babyId && activity.babyId.toLowerCase().includes(searchLower)) return true;
  if (activity.caretakerName && activity.caretakerName.toLowerCase().includes(searchLower)) return true;

  // Type guards for different activity types
  const isSleepActivity = (act: any): act is { 
    duration: number; 
    type?: string; 
    location?: string; 
    quality?: string;
    notes?: string;
  } => {
    return 'duration' in act;
  };
  
  const isFeedActivity = (act: any): act is { 
    amount: number; 
    type?: string; 
    unitAbbr?: string; 
    side?: string; 
    food?: string;
    notes?: string;
    bottleType?: string;
  } => {
    // Food logs (issue #203) also carry an amount but are searched separately
    return 'amount' in act && !('foodId' in act);
  };
  
  const isDiaperActivity = (act: any): act is { 
    condition: string; 
    type?: string; 
    color?: string;
    notes?: string;
  } => {
    return 'condition' in act;
  };
  
  const isNoteActivity = (act: any): act is { 
    content: string; 
    category?: string;
  } => {
    return 'content' in act;
  };
  
  const isBathActivity = (act: any): act is { 
    soapUsed: boolean; 
    notes?: string;
  } => {
    return 'soapUsed' in act;
  };
  
  const isPumpActivity = (act: any): act is { 
    leftAmount?: number; 
    rightAmount?: number; 
    totalAmount?: number; 
    unit?: string; 
    notes?: string;
  } => {
    return 'leftAmount' in act || 'rightAmount' in act;
  };
  
  const isMilestoneActivity = (act: any): act is { 
    title: string; 
    category: string; 
    description?: string;
  } => {
    return 'title' in act && 'category' in act;
  };
  
  const isMeasurementActivity = (act: any): act is { 
    value: number; 
    unit: string; 
    type?: string; 
    notes?: string;
  } => {
    return 'value' in act && 'unit' in act;
  };
  
  const isMedicineActivity = (act: any): act is {
    doseAmount: number;
    medicineId: string;
    unitAbbr?: string;
    notes?: string;
    medicine?: { name?: string };
  } => {
    return 'doseAmount' in act && 'medicineId' in act;
  };
  
  // Check type-specific fields
  if (isSleepActivity(activity)) {
    if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
    if (activity.location && activity.location.toLowerCase().includes(searchLower)) return true;
    if (activity.quality && activity.quality.toLowerCase().includes(searchLower)) return true;
    if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
    return false;
  }
  
  if (isFeedActivity(activity)) {
    if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
    if (activity.amount && activity.amount.toString().includes(searchLower)) return true;
    if (activity.unitAbbr && activity.unitAbbr.toLowerCase().includes(searchLower)) return true;
    if (activity.side && activity.side.toLowerCase().includes(searchLower)) return true;
    if (activity.food && activity.food.toLowerCase().includes(searchLower)) return true;
    if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
    if (activity.bottleType && (activity.bottleType.toLowerCase().includes(searchLower) || t(activity.bottleType).toLowerCase().includes(searchLower))) return true;
    return false;
  }
  
  if (isDiaperActivity(activity)) {
    if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
    if (activity.condition && activity.condition.toLowerCase().includes(searchLower)) return true;
    if (activity.color && activity.color.toLowerCase().includes(searchLower)) return true;
    if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
    return false;
  }
  
  if (isNoteActivity(activity)) {
    if (activity.content && activity.content.toLowerCase().includes(searchLower)) return true;
    if (activity.category && activity.category.toLowerCase().includes(searchLower)) return true;
    return false;
  }
  
  if (isBathActivity(activity)) {
    if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
    return false;
  }
  
  if (isDrinkActivity(activity)) {
    return [activity.drinkType, drinkTypeLabel(activity.drinkType, t), activity.drinkAmount?.toString(), activity.unitAbbr, activity.notes]
      .some((value) => value?.toLowerCase().includes(searchLower));
  }

  if (isPumpActivity(activity)) {
    if (activity.leftAmount && activity.leftAmount.toString().includes(searchLower)) return true;
    if (activity.rightAmount && activity.rightAmount.toString().includes(searchLower)) return true;
    if (activity.totalAmount && activity.totalAmount.toString().includes(searchLower)) return true;
    if (activity.unit && activity.unit.toLowerCase().includes(searchLower)) return true;
    if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
    return false;
  }
  
  if (isMilestoneActivity(activity)) {
    if (activity.title && activity.title.toLowerCase().includes(searchLower)) return true;
    if (activity.category && activity.category.toLowerCase().includes(searchLower)) return true;
    if (activity.description && activity.description.toLowerCase().includes(searchLower)) return true;
    return false;
  }
  
  if (isMeasurementActivity(activity)) {
    if (activity.type && activity.type.toLowerCase().includes(searchLower)) return true;
    if (activity.value && activity.value.toString().includes(searchLower)) return true;
    if (activity.unit && activity.unit.toLowerCase().includes(searchLower)) return true;
    if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
    return false;
  }
  
  if (isMedicineActivity(activity)) {
    if (activity.doseAmount && activity.doseAmount.toString().includes(searchLower)) return true;
    if (activity.unitAbbr && activity.unitAbbr.toLowerCase().includes(searchLower)) return true;
    if (activity.notes && activity.notes.toLowerCase().includes(searchLower)) return true;
    if (activity.medicine && activity.medicine.name &&
        activity.medicine.name.toLowerCase().includes(searchLower)) return true;
    return false;
  }

  // Food log search (issue #203) - foodId is unique to food logs
  if ('foodId' in activity) {
    const act = activity as any;
    if (act.food?.name && act.food.name.toLowerCase().includes(searchLower)) return true;
    if (act.foodItems?.some((item: { name?: string }) => item.name?.toLowerCase().includes(searchLower))) return true;
    if (act.notes && act.notes.toLowerCase().includes(searchLower)) return true;
    if (act.reactionDescription && act.reactionDescription.toLowerCase().includes(searchLower)) return true;
    return false;
  }

  // Vaccine activity search
  if ('vaccineName' in activity) {
    const act = activity as any;
    if (act.vaccineName && act.vaccineName.toLowerCase().includes(searchLower)) return true;
    if (act.notes && act.notes.toLowerCase().includes(searchLower)) return true;
    if (act.administeredBy && act.administeredBy.toLowerCase().includes(searchLower)) return true;
    return false;
  }

  // Play activity search
  if ('activities' in activity && 'type' in activity) {
    const act = activity as any;
    if (act.type && act.type.toLowerCase().includes(searchLower)) return true;
    if (act.activities && act.activities.toLowerCase().includes(searchLower)) return true;
    if (act.location && act.location.toLowerCase().includes(searchLower)) return true;
    return false;
  }

  return false;
};
