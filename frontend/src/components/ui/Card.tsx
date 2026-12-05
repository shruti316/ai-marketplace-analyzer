import React from 'react';
import { cn } from '../../lib/utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'glass' | 'subtle';
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = 'default', children, ...props }, ref) => {
    const variants = {
      default: 'bg-[#FFFCF8] border border-[#E8DED3] shadow-[0_6px_22px_rgba(57,50,45,0.045)] text-[#39322D]',
      elevated: 'bg-[#F7F0E9] border border-[#E8DED3] shadow-[0_14px_32px_rgba(57,50,45,0.065)] text-[#39322D]',
      glass: 'bg-[#FFFCF8]/95 backdrop-blur-md border border-[#E8DED3] shadow-[0_6px_22px_rgba(57,50,45,0.045)] text-[#39322D]',
      subtle: 'bg-[#F7F0E9]/80 border border-[#E8DCD0] shadow-[0_2px_10px_rgba(57,50,45,0.035)] text-[#39322D]',
    };

    return (
      <div
        ref={ref}
        className={cn('rounded-[20px] p-5 sm:p-6 transition-all duration-150', variants[variant], className)}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';
