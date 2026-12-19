export type BrandMarkSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_CLASS: Record<BrandMarkSize, string> = {
  xs: 'h-4 w-4',
  sm: 'h-5 w-5',
  md: 'h-6 w-6',
  lg: 'h-8 w-8',
};

export function BrandMark({
  size = 'sm',
  className = '',
}: {
  size?: BrandMarkSize;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${SIZE_CLASS[size]} ${className}`}
    >
      <rect width="32" height="32" rx="7.5" fill="#191919" />
      <path
        d="M10.25 23.5V8.5H17.2C20.45 8.5 22.75 10.45 22.75 13.45C22.75 16.45 20.45 18.4 17.2 18.4H10.25"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="21.5" cy="22.3" r="2.1" fill="#F26444" />
    </svg>
  );
}
