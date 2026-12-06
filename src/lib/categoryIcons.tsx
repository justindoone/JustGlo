import React from 'react';
import {
  ArrowLeftRight,
  Banknote,
  Car,
  CreditCard,
  HeartPulse,
  Home,
  Landmark,
  Plane,
  ShoppingBag,
  ShoppingCart,
  Tv,
  User,
  Utensils,
  Wallet,
} from 'lucide-react';
import { PaymentMethod } from '../types/budget';

export const BrandLogoMark: React.FC<{
  className?: string;
  iconDataUrl?: string;
  alt?: string;
}> = ({ className = 'w-7 h-7', iconDataUrl, alt = 'JustGlo icon' }) => {
  return (
    <img
      src={iconDataUrl || '/assets/son-heart-icon.png?v=2'}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`${className} object-contain drop-shadow-[0_1px_3px_rgba(20,23,28,0.12)]`}
    />
  );
};

export function getCategoryIcon(category: string, className = 'w-4 h-4'): React.ReactNode {
  switch (category) {
    case 'Housing & Utilities':
      return <Home className={className} />;
    case 'Groceries':
      return <ShoppingCart className={className} />;
    case 'Dining & Restaurants':
      return <Utensils className={className} />;
    case 'Transportation & Fuel':
      return <Car className={className} />;
    case 'Healthcare & Pharmacy':
      return <HeartPulse className={className} />;
    case 'Subscriptions & Media':
      return <Tv className={className} />;
    case 'Shopping & Household':
      return <ShoppingBag className={className} />;
    case 'Personal Care & Wellness':
      return <User className={className} />;
    case 'Travel & Entertainment':
      return <Plane className={className} />;
    case 'Income & Paychecks':
      return <Banknote className={className} />;
    case 'Savings & Transfers':
      return <ArrowLeftRight className={className} />;
    default:
      return <Wallet className={className} />;
  }
}

export function getMethodIcon(method: PaymentMethod, className = 'w-3.5 h-3.5'): React.ReactNode {
  switch (method) {
    case 'cash':
      return <Banknote className={className} />;
    case 'card':
      return <CreditCard className={className} />;
    case 'bank':
    default:
      return <Landmark className={className} />;
  }
}
