import React from 'react';
import { cn } from '../../lib/utils';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    const baseStyles =
      'inline-flex items-center justify-center font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.98]';

    const variants = {
      primary:
        'bg-[#39322D] hover:bg-[#51463E] text-[#FFFCF8] shadow-xs focus-visible:ring-[#B8A99A] border border-transparent',
      secondary:
        'bg-[#FFFCF8] hover:bg-[#F7F0E9] text-[#39322D] border border-[#E8DED3] shadow-xs hover:border-[#B8A99A] focus-visible:ring-[#B8A99A]',
      outline:
        'bg-transparent hover:bg-[#F7F0E9] text-[#39322D] border border-[#E8DCD0] focus-visible:ring-[#B8A99A]',
      ghost:
        'bg-transparent hover:bg-[#F7F0E9] text-[#51463E] hover:text-[#39322D] border border-transparent focus-visible:ring-[#B8A99A]',
      danger:
        'bg-[#9B4A3C] hover:bg-[#823B2F] text-[#FFFCF8] shadow-xs focus-visible:ring-[#B65D4F] border border-transparent',
    };

    const sizes = {
      sm: 'text-xs px-3 py-1.5 rounded-lg min-h-[36px] gap-1.5',
      md: 'text-sm px-4 py-2 rounded-xl min-h-[42px] gap-2',
      lg: 'text-base px-6 py-2.5 rounded-xl min-h-[48px] gap-2.5',
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          leftIcon && <span className="shrink-0">{leftIcon}</span>
        )}
        <span>{children}</span>
        {!isLoading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
      </button>
    );
  }
);

Button.displayName = 'Button';
