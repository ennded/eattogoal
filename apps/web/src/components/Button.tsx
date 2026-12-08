import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'text';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  children: ReactNode;
}

const baseClasses =
  'inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-5 rounded-full font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white hover:bg-primary/90',
  secondary: 'bg-primary-tint text-primary hover:bg-primary-tint/80',
  text: 'bg-transparent text-primary hover:bg-primary-tint px-3',
};

export function Button({ variant = 'primary', className, children, ...rest }: ButtonProps) {
  const classes = [baseClasses, variantClasses[variant], className].filter(Boolean).join(' ');

  return (
    <button className={classes} {...rest}>
      {children}
    </button>
  );
}
