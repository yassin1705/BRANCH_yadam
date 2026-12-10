import type { ButtonHTMLAttributes, ReactNode } from 'react'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: ReactNode
  children: ReactNode
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#173F75] text-white border border-[#173F75] hover:bg-[#102C50] hover:border-[#102C50] focus-visible:ring-2 focus-visible:ring-[#3569A5]/40',
  secondary:
    'bg-white text-[#172B45] border border-[#E6EBF2] hover:bg-[#F7F9FC] hover:border-[#CBD5E1] focus-visible:ring-2 focus-visible:ring-[#3569A5]/30',
  ghost:
    'bg-transparent text-[#738198] border border-transparent hover:bg-[#EAF1FA]/60 hover:text-[#173F75] focus-visible:ring-2 focus-visible:ring-[#3569A5]/30',
  danger:
    'bg-white text-[#B42318] border border-[#F2D0CE] hover:bg-[#FEF3F2] focus-visible:ring-2 focus-visible:ring-[#B42318]/30',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-4 text-sm gap-2',
  lg: 'h-10 px-5 text-sm gap-2',
}

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center rounded-md font-medium transition-colors duration-150 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
    </button>
  )
}
