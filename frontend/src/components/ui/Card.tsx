import React, { useRef } from 'react';
import { cn } from '../../lib/utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'glass' | 'subtle';
  spotlight?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = 'default', spotlight = true, children, onMouseMove, ...props }, ref) => {
    const internalRef = useRef<HTMLDivElement | null>(null);

    const variants = {
      default: 'bg-[#FFFCF8] border border-[#E8DED3] shadow-[0_6px_22px_rgba(57,50,45,0.045)] text-[#39322D]',
      elevated: 'bg-[#F7F0E9] border border-[#E8DED3] shadow-[0_14px_32px_rgba(57,50,45,0.065)] text-[#39322D]',
      glass: 'bg-[#FFFCF8]/95 backdrop-blur-md border border-[#E8DED3] shadow-[0_6px_22px_rgba(57,50,45,0.045)] text-[#39322D]',
      subtle: 'bg-[#F7F0E9]/80 border border-[#E8DCD0] shadow-[0_2px_10px_rgba(57,50,45,0.035)] text-[#39322D]',
    };

    const setMergedRef = (node: HTMLDivElement | null) => {
      internalRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
    };

    const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (spotlight && internalRef.current) {
        const rect = internalRef.current.getBoundingClientRect();
        internalRef.current.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        internalRef.current.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }
      onMouseMove?.(e);
    };

    return (
      <div
        ref={setMergedRef}
        onMouseMove={handleMouseMove}
        className={cn(
          'rounded-[20px] p-5 sm:p-6 transition-all duration-200',
          spotlight && 'cursor-spotlight-card',
          variants[variant],
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';
