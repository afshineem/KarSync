import React from 'react';
import { Users } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { WorkersView } from './WorkersView';
import { LiquidGlassModal } from './ui/LiquidGlassModal';

// Scoped dictionary for WorkersModal
const COPY = {
  fa: {
    title: 'سامانه مدیریت پرسنل و کارکنان',
    subtitle: 'کلید میانبر Shift + P • جهت خروج کلید Esc را بزنید',
    closeTooltip: 'بستن (Esc)'
  },
  ku: {
    title: 'بەڕێوەبردنی کرێکاران و پرسنل',
    subtitle: 'کلیلەکانی خێرا Shift + P • داگرتنی Esc بۆ داخستن',
    closeTooltip: 'داخستن (Esc)'
  },
  en: {
    title: 'Personnel & Workers Management',
    subtitle: 'Shortcut: Shift + P • Press Esc to close',
    closeTooltip: 'Close (Esc)'
  }
};

export function WorkersModal({ isOpen, onClose }) {
  const { language, direction } = useLanguage();
  const txt = COPY[language] || COPY.fa;

  if (!isOpen) return null;

  return (
    <LiquidGlassModal
      isOpen={isOpen}
      onClose={onClose}
      dir={direction}
      size="2xl"
      accent="sky"
      zIndexClass="z-[100]"
      icon={Users}
      title={txt.title}
      badge="Shift + P"
      subtitle={txt.subtitle}
      closeLabel={txt.closeTooltip}
      shellClassName="h-[92dvh] sm:h-[90dvh]"
      bodyClassName="p-3 sm:p-6"
    >
      <div className="max-w-7xl mx-auto">
        <WorkersView />
      </div>
    </LiquidGlassModal>
  );
}
