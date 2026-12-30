'use client';

import React, { useMemo } from 'react';
import { CupSoda } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { Card, CardContent } from '@/src/components/ui/card';
import {
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/src/components/ui/accordion';
import { styles } from './reports.styles';
import { ActivityType, DateRange } from './reports.types';
import { useLocalization } from '@/src/context/localization';
import { useUnit } from '@/src/hooks/useUnit';
import { drinkTypeLabel, isDrinkActivity, roundVolume, sumDrinks } from '@/src/utils/drinkLog';

interface DrinkStatsSectionProps {
  activities: ActivityType[];
  dateRange: DateRange;
  unit: string;
}

/**
 * DrinkStatsSection Component
 *
 * Displays drinks other than milk feeds (issue #332), in total and by drink.
 * Rendered only when the range has any.
 */
const DrinkStatsSection: React.FC<DrinkStatsSectionProps> = ({ activities, dateRange, unit }) => {
  const { t } = useLocalization();
  const { unitSymbol } = useUnit();
  const totals = useMemo(() => sumDrinks(activities.filter(isDrinkActivity), unit), [activities, unit]);

  if (totals.count === 0 || !dateRange.from || !dateRange.to) return null;

  const start = new Date(dateRange.from).setHours(0, 0, 0, 0);
  const end = new Date(dateRange.to).setHours(23, 59, 59, 999);
  const days = Math.max(1, Math.round((end - start) / (24 * 60 * 60 * 1000)));
  const volume = (amount: number) => `${roundVolume(amount, unit)} ${unitSymbol(unit)}`;

  const cards = [
    { label: t('Total Drinks'), value: totals.count },
    ...(totals.amount > 0 ? [{ label: t('Avg total/day'), value: volume(totals.amount / days) }] : []),
    ...totals.byType.map(({ drinkType, count, amount }) => ({
      label: drinkTypeLabel(drinkType, t),
      value: amount > 0 ? `${count}x (${volume(amount)})` : `${count}x`,
    })),
  ];

  return (
    <AccordionItem value="drinks">
      <AccordionTrigger className={cn(styles.accordionTrigger, "reports-accordion-trigger")}>
        <CupSoda aria-hidden="true" className={cn(styles.accordionTriggerIcon, "reports-accordion-trigger-icon reports-icon-drink")} />
        <span>{t('Drink Statistics')}</span>
      </AccordionTrigger>
      <AccordionContent className={styles.accordionContent}>
        <div className={styles.statsGrid}>
          {cards.map(({ label, value }, index) => (
            <Card key={index} className={cn(styles.statCard, "reports-stat-card")}>
              <CardContent className="p-4">
                <div className={cn(styles.statCardValue, "reports-stat-card-value")}>{value}</div>
                <div className={cn(styles.statCardLabel, "reports-stat-card-label")}>{label}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
};

export default DrinkStatsSection;
