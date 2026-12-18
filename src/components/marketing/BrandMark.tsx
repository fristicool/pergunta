export function BrandMark({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const dim = size === 'md' ? 'h-6 w-6 rounded-[6px]' : 'h-5 w-5 rounded-[5px]';
  const icon = size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3';

  return (
    <span
      className={`flex shrink-0 items-center justify-center bg-[#191919] text-white ${dim}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={icon}
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5.5 12.5V3.5H9C10.52 3.5 11.5 4.4 11.5 5.85C11.5 7.3 10.52 8.2 9 8.2H5.5" />
      </svg>
    </span>
  );
}
