import { Baby, Gender } from '@prisma/client';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/src/components/ui/dialog';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { useState, useEffect } from 'react';
import { useLocalization } from '@/src/context/localization';
import FeedTimerTypesField from '@/src/components/forms/FeedTimerTypesField';
import { FEED_TIMER_CATEGORIES, FeedTimerCategory, parseFeedTimerTypes } from '@/src/utils/feedTimerConfig';

interface BabyModalProps {
  open: boolean;
  onClose: () => void;
  isEditing: boolean;
  baby: Baby | null;
}

const defaultFormData = {
  firstName: '',
  lastName: '',
  birthDate: '',
  gender: '',
  inactive: false,
  feedWarningTime: '03:00',
  diaperWarningTime: '02:00',
  pumpWarningTime: '03:00',
  feedTimerFrom: 'start',
  feedTimerTypes: [...FEED_TIMER_CATEGORIES] as FeedTimerCategory[],
  toddlerMode: false,
};

export default function BabyModal({
  open,
  onClose,
  isEditing,
  baby,
}: BabyModalProps) {
  const { t } = useLocalization();
  const [formData, setFormData] = useState(defaultFormData);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset form when modal opens/closes or baby changes
  useEffect(() => {
    if (baby && open) {
      const birthDate = baby.birthDate instanceof Date 
        ? baby.birthDate.toISOString().split('T')[0]
        : new Date(baby.birthDate as string).toISOString().split('T')[0];

      setFormData({
        firstName: baby.firstName,
        lastName: baby.lastName,
        birthDate,
        gender: baby.gender || '',
        inactive: baby.inactive || false,
        feedWarningTime: baby.feedWarningTime || '03:00',
        diaperWarningTime: baby.diaperWarningTime || '02:00',
        pumpWarningTime: baby.pumpWarningTime || '03:00',
        feedTimerFrom: (baby as any).feedTimerFrom || 'start',
        feedTimerTypes: parseFeedTimerTypes((baby as any).feedTimerTypes) ?? [...FEED_TIMER_CATEGORIES],
        toddlerMode: baby.toddlerMode ?? false,
      });
    } else if (!open) {
      setFormData(defaultFormData);
    }
  }, [baby, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    try {
      setIsSubmitting(true);
      const response = await fetch('/api/baby', {
        method: isEditing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...formData,
          id: baby?.id,
          birthDate: new Date(formData.birthDate),
          gender: formData.gender as Gender,
          // null = all feeds count (default)
          feedTimerTypes: formData.feedTimerTypes.length === FEED_TIMER_CATEGORIES.length
            ? null
            : JSON.stringify(formData.feedTimerTypes),
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to save baby');
      }

      onClose();
    } catch (error) {
      console.error('Error saving baby:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setFormData(defaultFormData);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="dialog-content !p-4 sm:!p-6">
        <DialogHeader className="dialog-header">
          <DialogTitle className="dialog-title">
            {isEditing ? 'Edit Baby' : 'Add New Baby'}
          </DialogTitle>
          <DialogDescription className="dialog-description">
            {isEditing 
              ? "Update your baby's information" 
              : "Enter your baby's information to start tracking"
            }
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="form-label">{t('First Name')}</label>
              <Input
                value={formData.firstName}
                onChange={(e) =>
                  setFormData({ ...formData, firstName: e.target.value })
                }
                className="w-full"
                placeholder="Enter first name"
                required
              />
            </div>
            <div>
              <label className="form-label">{t('Last Name')}</label>
              <Input
                value={formData.lastName}
                onChange={(e) =>
                  setFormData({ ...formData, lastName: e.target.value })
                }
                className="w-full"
                placeholder="Enter last name"
                required
              />
            </div>
          </div>
          <div>
            <label className="form-label">{t('Birth Date')}</label>
            <Input
              type="date"
              value={formData.birthDate}
              onChange={(e) =>
                setFormData({ ...formData, birthDate: e.target.value })
              }
              className="w-full"
              required
            />
          </div>
          <div>
            <label className="form-label">{t('Gender')}</label>
            <Select
              value={formData.gender}
              onValueChange={(value) =>
                setFormData({ ...formData, gender: value })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select gender" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MALE">{t('Male')}</SelectItem>
                <SelectItem value="FEMALE">{t('Female')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="form-label">{t('Feed Warning Time (hh:mm)')}</label>
              <Input
                type="text"
                pattern="[0-9]{2}:[0-9]{2}"
                value={formData.feedWarningTime}
                onChange={(e) =>
                  setFormData({ ...formData, feedWarningTime: e.target.value })
                }
                className="w-full"
                placeholder="03:00"
                required
              />
            </div>
            <div>
              <label className="form-label">{t('Diaper Warning Time (hh:mm)')}</label>
              <Input
                type="text"
                pattern="[0-9]{2}:[0-9]{2}"
                value={formData.diaperWarningTime}
                onChange={(e) =>
                  setFormData({ ...formData, diaperWarningTime: e.target.value })
                }
                className="w-full"
                placeholder="02:00"
                required
              />
            </div>
            <div>
              <label className="form-label">{t('Pump Warning Time (hh:mm)')}</label>
              <Input
                type="text"
                pattern="[0-9]{2}:[0-9]{2}"
                value={formData.pumpWarningTime}
                onChange={(e) =>
                  setFormData({ ...formData, pumpWarningTime: e.target.value })
                }
                className="w-full"
                placeholder="03:00"
                required
              />
            </div>
          </div>
          <div>
            <label className="form-label">{t('Feed timer counts from')}</label>
            <Select
              value={formData.feedTimerFrom}
              onValueChange={(value) =>
                setFormData({ ...formData, feedTimerFrom: value })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="start">{t('Start of feeding')}</SelectItem>
                <SelectItem value="end">{t('End of feeding')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <FeedTimerTypesField
            value={formData.feedTimerTypes}
            onChange={(feedTimerTypes) => setFormData({ ...formData, feedTimerTypes })}
          />
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              id="toddlerMode"
              checked={formData.toddlerMode}
              onChange={(e) =>
                setFormData({ ...formData, toddlerMode: e.target.checked })
              }
              className="h-4 w-4 rounded border-gray-300"
            />
            <label htmlFor="toddlerMode" className="text-sm text-gray-700">
              {t('Toddler Mode (hides the Feed, Diaper and Pump tiles)')}
            </label>
          </div>
          {isEditing && (
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="inactive"
                checked={formData.inactive}
                onChange={(e) =>
                  setFormData({ ...formData, inactive: e.target.checked })
                }
                className="h-4 w-4 rounded border-gray-300"
              />
              <label htmlFor="inactive" className="text-sm text-gray-700">
                {t('Mark as Inactive')}
              </label>
            </div>
          )}
          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3 mt-6">
            <Button 
              type="button" 
              variant="outline" 
              onClick={handleClose}
              className="hover:bg-slate-50"
              disabled={isSubmitting}
            >
              {t('Cancel')}
            </Button>
            <Button 
              type="submit"
              className="bg-gradient-to-r from-teal-600 to-emerald-600 text-white hover:from-teal-700 hover:to-emerald-700"
              disabled={isSubmitting}
            >
              {isSubmitting 
                ? 'Saving...' 
                : isEditing 
                  ? 'Save Changes' 
                  : 'Add Baby'
              }
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
