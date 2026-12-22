import React from 'react';
import { Briefcase } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { CounterpartiesView } from './CounterpartiesView';
import { LiquidGlassModal } from './ui/LiquidGlassModal';

const COPY = {
  fa: {
    title: 'مدیریت طرف‌حساب‌ها و اشخاص',
    subtitle: 'کارفرمایان، تامین‌کنندگان مصالح، پیمانکاران فرعی و مشتریان پروژه',
    closeAria: 'بستن (Esc)'
  },
  ku: {
    title: 'بەڕێوەبردنی لایەنەکانی حیساب',
    subtitle: 'خاوەن کارەکان، دابینکەران و بەڵێندەرە لاوەکییەکان',
    closeAria: 'داخستن (Esc)'
  },
  en: {
    title: 'Counterparties Management',
    subtitle: 'Clients, material suppliers, subcontractors, and project stakeholders',
    closeAria: 'Close (Esc)'
  }
};

export function CounterpartiesModal({ isOpen, onClose }) {
  const { language, direction } = useLanguage();
  const langKey = language === 'fa' ? 'fa' : language === 'ku' ? 'ku' : 'en';
  const c = COPY[langKey] || COPY.fa;

  if (!isOpen) return null;

  return (
    <LiquidGlassModal
      isOpen={isOpen}
      onClose={onClose}
      dir={direction}
      size="2xl"
      accent="sky"
      zIndexClass="z-[100]"
      icon={Briefcase}
      title={c.title}
      badge="Shift + C"
      subtitle={c.subtitle}
      closeLabel={c.closeAria}
      shellClassName="h-[92dvh] sm:h-[90dvh]"
      bodyClassName="p-3 sm:p-6 select-none"
    >
      <div className="max-w-7xl mx-auto">
        <CounterpartiesView />
      </div>
    </LiquidGlassModal>
  );
}
