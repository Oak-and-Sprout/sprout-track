'use client';

import React, { useState, useEffect, useId } from 'react';
import { Minus, Plus } from 'lucide-react';
import { DrinkLogResponse } from '@/app/api/types';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Textarea } from '@/src/components/ui/textarea';
import { DateTimePicker } from '@/src/components/ui/date-time-picker';
import { FormPage, FormPageContent, FormPageFooter } from '@/src/components/ui/form-page';
import { useTimezone } from '@/app/context/timezone';
import { useToast } from '@/src/components/ui/toast';
import { handleExpirationError } from '@/src/lib/expiration-error-handler';
import { useLocalization } from '@/src/context/localization';
import { useUnit } from '@/src/hooks/useUnit';
import { readCachedDefaultBottleUnit } from '@/src/utils/defaultBottleUnit';
import { DRINK_TYPES, DRINK_UNITS, MAX_DRINK_TYPE_LENGTH, drinkTypeLabel } from '@/src/utils/drinkLog';

interface DrinkFormProps {
  isOpen: boolean;
  onClose: () => void;
  babyId: string | undefined;
  initialTime: string;
  activity?: DrinkLogResponse;
  onSuccess?: () => void;
}

const parseTime = (value: string) => {
  const date = new Date(value);
  return isNaN(date.getTime()) ? new Date() : date;
};

const parseAmount = (value: string) => Number(value.replace(',', '.')) || 0;

const authHeaders = () => {
  const authToken = localStorage.getItem('authToken');
  return { 'Authorization': authToken ? `Bearer ${authToken}` : '' };
};

/** Log or edit a drink that isn't a milk feed (#332): water, tea, juice or the family's own. */
export default function DrinkForm({ isOpen, onClose, babyId, initialTime, activity, onSuccess }: DrinkFormProps) {
  const { t } = useLocalization();
  const { unitSymbol } = useUnit();
  const { toUTCString } = useTimezone();
  const { showToast } = useToast();
  const formId = useId();

  const [time, setTime] = useState<Date>(() => parseTime(initialTime));
  const [drinkType, setDrinkType] = useState('');
  const [isCustom, setIsCustom] = useState(false);
  const [customTypes, setCustomTypes] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('OZ');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  // Only on open or when another entry is shown: initialTime keeps moving with
  // the clock and must not reset what was typed
  useEffect(() => {
    if (!isOpen) return;
    setTime(parseTime(activity?.time ?? initialTime));
    setDrinkType(activity?.drinkType ?? '');
    setIsCustom(false);
    setAmount(activity?.drinkAmount?.toString() ?? '');
    setUnit(activity?.unitAbbr ?? readCachedDefaultBottleUnit());
    setNotes(activity?.notes ?? '');

    fetch('/api/drink-log?drinkTypes=true', { headers: authHeaders() })
      .then((response) => response.json())
      .then((result) => { if (result.success) setCustomTypes(result.data); })
      .catch((error) => console.error('Error fetching custom drinks:', error));
  }, [isOpen, activity?.id]);

  const drinkOptions = Array.from(new Set([...DRINK_TYPES, ...customTypes, ...(activity ? [activity.drinkType] : [])]));

  const stepAmount = (direction: 1 | -1) => {
    const step = unit === 'ML' ? 5 : 0.5;
    const next = Math.max(0, parseAmount(amount) + direction * step);
    setAmount(next ? String(Math.round(next * 100) / 100) : '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!babyId || !drinkType.trim() || loading) return;

    setLoading(true);
    try {
      const response = await fetch(`/api/drink-log${activity ? `?id=${activity.id}` : ''}`, {
        method: activity ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          babyId,
          time: toUTCString(time),
          drinkType,
          drinkAmount: parseAmount(amount) || null,
          unitAbbr: unit,
          notes: notes || null,
        }),
      });

      if (!response.ok) {
        if (response.status === 403) {
          const { isExpirationError } = await handleExpirationError(response, showToast, 'tracking drinks');
          if (isExpirationError) return;
        }
        throw new Error(`Saving the drink failed with status ${response.status}`);
      }

      onClose();
      onSuccess?.();
    } catch (error) {
      console.error('Error saving drink log:', error);
      showToast({ variant: 'error', title: t('Error'), message: t('Failed to save drink'), duration: 5000 });
    } finally {
      setLoading(false);
    }
  };

  const stepButton = (direction: 1 | -1) => (
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={() => stepAmount(direction)}
      disabled={loading}
      className="bg-gradient-to-r from-teal-600 to-emerald-600 border-0 rounded-full h-14 w-14 flex items-center justify-center shadow-lg hover:shadow-xl hover:-translate-y-0.5"
      aria-label={direction === 1 ? t('Increase amount') : t('Decrease amount')}
    >
      {direction === 1
        ? <Plus className="h-5 w-5 text-white" aria-hidden="true" />
        : <Minus className="h-5 w-5 text-white" aria-hidden="true" />}
    </Button>
  );

  return (
    <FormPage
      isOpen={isOpen}
      onClose={onClose}
      title={activity ? t('Edit Drink') : t('Log Drink')}
      description={t('Water, tea, juice and other drinks that are not milk feeds')}
    >
      <FormPageContent>
        <form onSubmit={handleSubmit}>
          <div className="space-y-6">
            <div>
              <label className="form-label">{t('Time')}</label>
              <DateTimePicker value={time} onChange={setTime} disabled={loading} placeholder={t('Select drink time...')} />
            </div>

            <div>
              <label className="form-label mb-2">{t('Drink')}</label>
              <div className="flex flex-wrap gap-2">
                {drinkOptions.map((option) => {
                  const selected = !isCustom && drinkType === option;
                  return (
                    <Button
                      key={option}
                      type="button"
                      variant={selected ? 'default' : 'outline'}
                      aria-pressed={selected}
                      className="flex-1 min-w-[100px]"
                      onClick={() => { setIsCustom(false); setDrinkType(option); }}
                      disabled={loading}
                    >
                      {drinkTypeLabel(option, t)}
                    </Button>
                  );
                })}
                <Button
                  type="button"
                  variant={isCustom ? 'default' : 'outline'}
                  aria-pressed={isCustom}
                  className="flex-1 min-w-[100px]"
                  onClick={() => { setIsCustom(true); setDrinkType(''); }}
                  disabled={loading}
                >
                  {t('Other')}
                </Button>
              </div>
              {isCustom && (
                <Input
                  type="text"
                  value={drinkType}
                  onChange={(e) => setDrinkType(e.target.value)}
                  maxLength={MAX_DRINK_TYPE_LENGTH}
                  className="mt-2"
                  placeholder={t('Name of the drink')}
                  aria-label={t('Name of the drink')}
                  autoFocus
                  disabled={loading}
                />
              )}
            </div>

            <div>
              <label htmlFor={`${formId}-amount`} className="form-label mb-2">{t('Amount')} ({unitSymbol(unit)})</label>
              <div className="flex items-center justify-center mb-4">
                {stepButton(-1)}
                <Input
                  id={`${formId}-amount`}
                  type="text"
                  value={amount}
                  onChange={(e) => { if (/^\d*[.,]?\d*$/.test(e.target.value)) setAmount(e.target.value); }}
                  className="w-24 mx-3 text-center"
                  placeholder={t('Amount')}
                  inputMode="decimal"
                  disabled={loading}
                />
                {stepButton(1)}
              </div>
              <div className="flex space-x-2">
                {DRINK_UNITS.map((option) => (
                  <Button
                    key={option}
                    type="button"
                    variant={unit === option ? 'default' : 'outline'}
                    aria-pressed={unit === option}
                    className="w-full"
                    onClick={() => setUnit(option)}
                    disabled={loading}
                  >
                    {unitSymbol(option)}
                  </Button>
                ))}
              </div>
            </div>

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
          <Button onClick={handleSubmit} disabled={loading || !drinkType.trim()}>
            {activity ? t('Update') : t('Save')}
          </Button>
        </div>
      </FormPageFooter>
    </FormPage>
  );
}
