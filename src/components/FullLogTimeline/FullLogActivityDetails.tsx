import React from 'react';
import { Button } from '@/src/components/ui/button';
import { Trash2, Pencil, Copy } from 'lucide-react';
import {
  FormPage,
  FormPageContent,
  FormPageFooter
} from '@/src/components/ui/form-page';
import { FullLogActivityDetailsProps } from './full-log-timeline.types';
import { getActivityDetails, formatTime } from '@/src/components/Timeline/utils';
import { useLocalization } from '@/src/context/localization';
import { useUnit } from '@/src/hooks/useUnit';
import { FeedLogResponse } from '@/app/api/types';
import LinkedFeedsSection from '@/src/components/forms/FeedForm/LinkedFeedsSection';

import './full-log-timeline.css';

/**
 * FullLogActivityDetails Component
 * 
 * Displays detailed information about a selected activity
 */
const FullLogActivityDetails: React.FC<FullLogActivityDetailsProps> = ({
  activity,
  settings,
  isOpen,
  onClose,
  onDelete,
  onEdit,
  onDuplicate,
}) => {
  const { t } = useLocalization();
  const { unitSymbol } = useUnit();
  
  if (!activity) return null;

  // Special medicine details rendering
  let medicineDetails: { label: string; value: string }[] | null = null;
  if ('doseAmount' in activity && 'medicineId' in activity) {
    let medName = t('Medicine');
    if ('medicine' in activity && activity.medicine && typeof activity.medicine === 'object' && 'name' in activity.medicine) {
      medName = (activity.medicine as { name?: string }).name || medName;
    }
    const dose = activity.doseAmount ? `${activity.doseAmount} ${unitSymbol(activity.unitAbbr)}`.trim() : '';
    const medTime = activity.time ? formatTime(activity.time, settings, true, t) : '';
    let notes = activity.notes ? activity.notes : '';
    if (notes.length > 50) notes = notes.substring(0, 50) + '...';
    medicineDetails = [
      { label: t('Medicine'), value: medName },
      { label: t('Amount'), value: dose },
      { label: t('Time'), value: medTime },
      ...(notes ? [{ label: t('Notes'), value: notes }] : []),
      ...(activity.caretakerName ? [{ label: t('Caretaker'), value: activity.caretakerName }] : [])
    ];
  }
  const activityDetails = getActivityDetails(activity, settings, t);
  
  const handleEdit = () => {
    if (activity) {
      // Food log (issue #203) - foodId is unique to food logs
      if ('foodId' in activity) {
        onEdit(activity, 'food');
      }
      // Check play activity before sleep since both have duration and type
      else
      if ('activities' in activity && 'type' in activity && ['TUMMY_TIME', 'INDOOR_PLAY', 'OUTDOOR_PLAY', 'WALK', 'CUSTOM'].includes((activity as any).type)) {
        onEdit(activity, 'play');
      }
      // Check for breast milk adjustment before pump
      else if ('reason' in activity && 'amount' in activity && !('type' in activity) && !('leftAmount' in activity)) {
        onEdit(activity, 'breast-milk-adjustment');
      }
      // Check for pump activity first since it can also have duration
      else if ('leftAmount' in activity || 'rightAmount' in activity) {
        onEdit(activity, 'pump');
      }
      else if ('duration' in activity) onEdit(activity, 'sleep');
      else if ('amount' in activity) onEdit(activity, 'feed');
      else if ('condition' in activity) onEdit(activity, 'diaper');
      else if ('content' in activity) onEdit(activity, 'note');
      else if ('soapUsed' in activity) onEdit(activity, 'bath');
      else if ('vaccineName' in activity) onEdit(activity, 'vaccine');
      else if ('title' in activity && 'category' in activity) onEdit(activity, 'milestone');
      else if ('value' in activity && 'unit' in activity) onEdit(activity, 'measurement');
      else if ('doseAmount' in activity && 'medicineId' in activity) onEdit(activity, 'medicine');
    }
  };

  return (
    <FormPage 
      isOpen={isOpen} 
      onClose={onClose}
      title={activityDetails.title}
    >
      <FormPageContent>
        <div className="space-y-4 p-4">
          {medicineDetails ? (
            medicineDetails.map((detail, index) => {
              const isMultiline = detail.value.includes('\n');
              return (
                <div key={index} className={`flex ${isMultiline ? 'flex-col gap-1' : 'justify-between items-center'}`}>
                  <span className="text-sm font-medium text-gray-500 full-log-timeline-details-label">{detail.label}:</span>
                  <span className={`text-sm text-gray-900 full-log-timeline-details-value ${isMultiline ? 'whitespace-pre-line break-words' : ''}`}>{detail.value}</span>
                </div>
              );
            })
          ) : (
            activityDetails.details.map((detail, index) => {
              const isMultiline = detail.value.includes('\n');
              return (
                <div key={index} className={`flex ${isMultiline ? 'flex-col gap-1' : 'justify-between items-center'}`}>
                  <span className="text-sm font-medium text-gray-500 full-log-timeline-details-label">{detail.label}:</span>
                  <span className={`text-sm text-gray-900 full-log-timeline-details-value ${isMultiline ? 'whitespace-pre-line break-words' : ''}`}>{detail.value}</span>
                </div>
              );
            })
          )}
          {'amount' in activity && 'type' in activity && activity.type === 'BREAST' && 'babyId' in activity && (
            <LinkedFeedsSection
              activity={activity as FeedLogResponse}
              babyId={activity.babyId}
              readOnly
            />
          )}
        </div>
      </FormPageContent>
      <FormPageFooter>
        <div className="flex justify-between gap-2 w-full px-4 py-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              onClick={() => onDelete(activity)}
            >
              <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
              {t('Delete')}
            </Button>
            <Button
              variant="outline"
              onClick={handleEdit}
            >
              <Pencil className="h-4 w-4 mr-2" aria-hidden="true" />
              {t('Edit')}
            </Button>
            {onDuplicate && 'foodId' in activity && (
              <Button
                variant="outline"
                onClick={() => onDuplicate(activity)}
              >
                <Copy className="h-4 w-4 mr-2" aria-hidden="true" />
                {t('Duplicate')}
              </Button>
            )}
          </div>
          <Button
            variant="outline"
            onClick={onClose}
          >
            {t('Close')}
          </Button>
        </div>
      </FormPageFooter>
    </FormPage>
  );
};

export default FullLogActivityDetails;
