'use client';

import React, { useState, useEffect, useId } from 'react';
import { PottyLogResponse } from '@/app/api/types';
import { Button } from '@/src/components/ui/button';
import { DateTimePicker } from '@/src/components/ui/date-time-picker';
import { Textarea } from '@/src/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { FormPage, FormPageContent, FormPageFooter } from '@/src/components/ui/form-page';
import { useTimezone } from '@/app/context/timezone';
import { useToast } from '@/src/components/ui/toast';
import { handleExpirationError } from '@/src/lib/expiration-error-handler';
import { useLocalization } from '@/src/context/localization';
import { PottyOutcomeValue, PottyWhatValue } from '@/src/utils/pottyLog';

interface PottyFormProps {
  isOpen: boolean;
  onClose: () => void;
  babyId: string | undefined;
  initialTime: string;
  activity?: PottyLogResponse;
  onSuccess?: () => void;
}

const parseTime = (value: string) => {
  const date = new Date(value);
  return isNaN(date.getTime()) ? new Date() : date;
};

/** Log or edit a potty visit (#301): potty training and elimination communication. */
export default function PottyForm({ isOpen, onClose, babyId, initialTime, activity, onSuccess }: PottyFormProps) {
  const { t } = useLocalization();
  const formId = useId();
  const { toUTCString } = useTimezone();
  const { showToast } = useToast();

  const [time, setTime] = useState<Date>(() => parseTime(initialTime));
  const [outcome, setOutcome] = useState<PottyOutcomeValue | ''>('');
  const [what, setWhat] = useState<PottyWhatValue | ''>('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTime(parseTime(activity?.time ?? initialTime));
    setOutcome(activity?.outcome ?? '');
    setWhat(activity?.what ?? '');
    setNotes(activity?.notes ?? '');
  }, [isOpen, activity?.id, initialTime]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!babyId || !outcome || isNaN(time.getTime())) return;

    setLoading(true);
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/potty-log${activity ? `?id=${activity.id}` : ''}`, {
        method: activity ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': authToken ? `Bearer ${authToken}` : '',
        },
        body: JSON.stringify({
          babyId,
          time: toUTCString(time),
          outcome,
          what: outcome === 'ATTEMPT' ? null : what || null,
          notes: notes || null,
        }),
      });

      if (!response.ok) {
        if (response.status === 403) {
          const { isExpirationError } = await handleExpirationError(response, showToast, 'tracking potty visits');
          if (isExpirationError) return;
        }
        throw new Error(t('Failed to save potty log'));
      }

      onClose();
      onSuccess?.();
    } catch (error) {
      console.error('Error saving potty log:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <FormPage
      isOpen={isOpen}
      onClose={onClose}
      title={activity ? t('Edit Potty') : t('Log Potty')}
      description={t('Record a potty visit or an accident')}
    >
      <FormPageContent>
        <form onSubmit={handleSubmit}>
          <div className="space-y-4">
            <div>
              <label className="form-label">{t('Time')}</label>
              <DateTimePicker value={time} onChange={setTime} disabled={loading} placeholder={t('Select potty time...')} />
            </div>

            <div>
              <label htmlFor={`${formId}-outcome`} className="form-label">{t('Outcome')}</label>
              <Select value={outcome} onValueChange={(value: PottyOutcomeValue) => setOutcome(value)} disabled={loading}>
                <SelectTrigger id={`${formId}-outcome`} className="w-full">
                  <SelectValue placeholder={t('Select outcome')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SUCCESS">{t('In the potty')}</SelectItem>
                  <SelectItem value="ACCIDENT">{t('Accident')}</SelectItem>
                  <SelectItem value="ATTEMPT">{t('Tried, nothing came')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {outcome && outcome !== 'ATTEMPT' && (
              <div>
                <label htmlFor={`${formId}-what`} className="form-label">{t('Type')}</label>
                <Select value={what} onValueChange={(value: PottyWhatValue) => setWhat(value)} disabled={loading}>
                  <SelectTrigger id={`${formId}-what`} className="w-full">
                    <SelectValue placeholder={t('Select type')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WET">{t('Wet')}</SelectItem>
                    <SelectItem value="DIRTY">{t('Dirty')}</SelectItem>
                    <SelectItem value="BOTH">{t('Wet and Dirty')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div>
              <label htmlFor={`${formId}-notes`} className="form-label">{t('Notes')}</label>
              <Textarea
                id={`${formId}-notes`}
                name="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                disabled={loading}
              />
            </div>
          </div>
        </form>
      </FormPageContent>
      <FormPageFooter>
        <div className="flex justify-end space-x-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={loading || !outcome}>
            {activity ? t('Update') : t('Save')}
          </Button>
        </div>
      </FormPageFooter>
    </FormPage>
  );
}
