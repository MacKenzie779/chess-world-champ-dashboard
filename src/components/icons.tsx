/** Small stroke icons (24px grid, currentColor). */
const I = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

export const IconFirst = () => <I d="M18 6l-6 6 6 6M8 6v12" />;
export const IconPrev = () => <I d="M15 6l-6 6 6 6" />;
export const IconNext = () => <I d="M9 6l6 6-6 6" />;
export const IconLast = () => <I d="M6 6l6 6-6 6M16 6v12" />;
export const IconFlip = () => <I d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />;
export const IconSun = () => <I d="M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z" />;
export const IconMoon = () => <I d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />;
export const IconExternal = () => <I d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" size={15} />;
export const IconSound = () => <I d="M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />;
export const IconMute = () => <I d="M4 9v6h4l5 4V5L8 9H4zM17 9l5 6M22 9l-5 6" />;
export const IconEye = () => <I d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" size={15} />;
