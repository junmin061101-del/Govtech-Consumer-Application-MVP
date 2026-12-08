// 모노 라인 아이콘 (currentColor). 이모지 대신 쓴다.
type P = { className?: string; filled?: boolean };
const base = (className = "h-5 w-5") => ({
  className,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

/** 현재 위치 (내비게이션 화살표) */
export const LocateIcon = ({ className, filled }: P) => (
  <svg {...base(className)}>
    <path d="M20 4 3.5 10.6l7 2.9 2.9 7L20 4Z" fill={filled ? "currentColor" : "none"} />
  </svg>
);
export const MicIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </svg>
);
export const StopIcon = ({ className }: P) => (
  <svg {...base(className)} stroke="none">
    <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
  </svg>
);
export const PlusIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const SendIcon = ({ className }: P) => (
  <svg {...base(className)} strokeWidth={2.2}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);
export const CameraIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-9Z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
);
export const ImageIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m20.5 16-4.5-4.5L7 19.5" />
  </svg>
);
export const FileIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8L14 3.5Z" />
    <path d="M14 3.5V8h4.5M9 13h6M9 16.5h4" />
  </svg>
);
export const ScreenIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <rect x="3" y="4.5" width="18" height="12" rx="1.5" />
    <path d="M8.5 20h7M12 16.5V20" />
  </svg>
);
export const ChatIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7.5L7 20.5V17.5H5A1.5 1.5 0 0 1 3.5 16V7A1.5 1.5 0 0 1 5 5.5Z" />
  </svg>
);
export const CloseIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const CheckIcon = ({ className }: P) => (
  <svg {...base(className)} strokeWidth={2.2}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const ChevronRightIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="m9.5 6 6 6-6 6" />
  </svg>
);
export const BellIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15l1.5-2ZM10 20.5a2 2 0 0 0 4 0" />
  </svg>
);
export const PhoneIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M5.5 4h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7L16 14l4 1.5v3A1.5 1.5 0 0 1 18.5 20 15.5 15.5 0 0 1 4 5.5 1.5 1.5 0 0 1 5.5 4Z" />
  </svg>
);
export const HomeIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z" />
  </svg>
);
export const RouteIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <circle cx="6" cy="18" r="2" />
    <circle cx="18" cy="6" r="2" />
    <path d="M8 18h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16" />
  </svg>
);
export const LinkIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
  </svg>
);
export const HeartIcon = ({ className, filled }: P) => (
  <svg {...base(className)}>
    <path d="M12 19.5S4 15 4 9.5A4 4 0 0 1 12 7.6a4 4 0 0 1 8 1.9c0 5.5-8 10-8 10Z" fill={filled ? "currentColor" : "none"} />
  </svg>
);
export const CommentIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M12 19.5c4.7 0 8.5-3.1 8.5-7s-3.8-7-8.5-7-8.5 3.1-8.5 7c0 1.7.7 3.2 1.9 4.4L4.5 20l3.8-1.3c1.1.5 2.4.8 3.7.8Z" />
  </svg>
);
export const MailIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
    <path d="m4 7 8 6 8-6" />
  </svg>
);
export const MapPinIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z" />
    <circle cx="12" cy="10" r="2.3" />
  </svg>
);
export const CompassIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
  </svg>
);
export const PipIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <rect x="12" y="11" width="6.5" height="5.5" rx="1" />
  </svg>
);
export const PuzzleIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M9 4.5h3v1.8a1.7 1.7 0 1 0 3.4 0V4.5H19a1 1 0 0 1 1 1V9h-1.8a1.7 1.7 0 1 0 0 3.4H20V19a1 1 0 0 1-1 1h-3.5v-1.8a1.7 1.7 0 1 0-3.4 0V20H5a1 1 0 0 1-1-1v-3.5h1.8a1.7 1.7 0 1 0 0-3.4H4V5.5a1 1 0 0 1 1-1h4Z" />
  </svg>
);
export const SearchIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" />
  </svg>
);
export const AlertIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M12 4 2.8 19.5h18.4L12 4ZM12 10v4.5M12 17.2v.3" />
  </svg>
);
export const ReplyIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M9.5 7 4.5 12l5 5M5 12h9a5.5 5.5 0 0 1 5.5 5.5" />
  </svg>
);
