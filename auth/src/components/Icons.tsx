import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

export function TalelLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'talel-logo-compact' : 'talel-logo-badge'} aria-label="Talel">
      <svg
        viewBox="0 0 120 120"
        className={compact ? 'talel-logo-svg-compact' : 'talel-logo-svg'}
        aria-hidden="true"
      >
        {/* Left half gear in white */}
        <path
          fill="#FFFFFF"
          d="M60 12l5.2 10.6a38 38 0 0 1 8.5 2.2L82 17l7.8 6.5-5.5 10.4a38 38 0 0 1 4.8 7l11.6-1.4 2.3 9.9-10.7 4.9a38 38 0 0 1 .4 8.8l10.3 5.7-3.1 9.7-11.5-2.2a38 38 0 0 1-5.4 6.6l4.7 10.8-8.3 5.9-8-8.7a38 38 0 0 1-8.7 1.6L59.9 108l-10-1.2 1.2-11.7a38 38 0 0 1-8.1-3.4l-9.2 7.4-7.2-7.2 6.8-9.6a38 38 0 0 1-3.9-7.8l-11.6.5-1.5-10 11.1-3.9a38 38 0 0 1 .7-8.8L18 47.6l3.9-9.4 11.2 3.1a38 38 0 0 1 6-6.2l-3.8-11.1 8.8-5.2 7.3 9.3a38 38 0 0 1 8.6-.9V12z"
          clipPath="url(#talel-left-clip)"
        />
        {/* Right half gear in amber gold */}
        <path
          fill="#E89B26"
          d="M60 12l5.2 10.6a38 38 0 0 1 8.5 2.2L82 17l7.8 6.5-5.5 10.4a38 38 0 0 1 4.8 7l11.6-1.4 2.3 9.9-10.7 4.9a38 38 0 0 1 .4 8.8l10.3 5.7-3.1 9.7-11.5-2.2a38 38 0 0 1-5.4 6.6l4.7 10.8-8.3 5.9-8-8.7a38 38 0 0 1-8.7 1.6L59.9 108l-10-1.2 1.2-11.7a38 38 0 0 1-8.1-3.4l-9.2 7.4-7.2-7.2 6.8-9.6a38 38 0 0 1-3.9-7.8l-11.6.5-1.5-10 11.1-3.9a38 38 0 0 1 .7-8.8L18 47.6l3.9-9.4 11.2 3.1a38 38 0 0 1 6-6.2l-3.8-11.1 8.8-5.2 7.3 9.3a38 38 0 0 1 8.6-.9V12z"
          clipPath="url(#talel-right-clip)"
        />
        <defs>
          <clipPath id="talel-left-clip">
            <polygon points="0,0 108,0 12,120 0,120" />
          </clipPath>
          <clipPath id="talel-right-clip">
            <polygon points="108,0 120,0 120,120 12,120" />
          </clipPath>
        </defs>
        {/* Inner dark navy cutout */}
        <circle cx="60" cy="60" r="24" fill="#0B1A33" />
        {/* Inner split ring */}
        <path d="M44 60a16 16 0 0 1 24.4-13.6" fill="none" stroke="#E89B26" strokeWidth="6" strokeLinecap="round" />
        <path d="M76 60a16 16 0 0 1-24.4 13.6" fill="none" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
        {/* Diagonal slash */}
        <line x1="34" y1="88" x2="60" y2="60" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" />
        <line x1="60" y1="60" x2="86" y2="32" stroke="#E89B26" strokeWidth="7" strokeLinecap="round" />
        <circle cx="60" cy="60" r="5" fill="#0B1A33" stroke="#E89B26" strokeWidth="2.5" />
      </svg>
      {!compact && <span className="talel-logo-text">TALEL</span>}
    </div>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </svg>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function EyeOffIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

export function ShieldCheckIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function BoltIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
}

export function SlidersSearchIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 7h10" />
      <path d="M4 17h6" />
      <circle cx="17" cy="7" r="2.5" />
      <circle cx="13" cy="17" r="2.5" />
      <path d="M19.5 19.5 22 22" />
      <circle cx="17" cy="17" r="2.5" opacity="0" />
    </svg>
  );
}

export function MailCheckIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
      <path d="m16 19 2 2 4-4" />
    </svg>
  );
}

export function MailIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
}

export function PhoneIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
      <path d="M12 18h.01" />
    </svg>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
  );
}

export function CarIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
      <circle cx="7" cy="17" r="2" />
      <path d="M9 17h6" />
      <circle cx="17" cy="17" r="2" />
    </svg>
  );
}

export function StoreIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
      <path d="M2 7h20" />
      <path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
