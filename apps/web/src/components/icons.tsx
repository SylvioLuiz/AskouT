import type { ReactNode } from 'react';
import type { EventKind } from '../lib/types.ts';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const HomeIcon = () => (
  <Svg>
    <path d="M4 11l8-7 8 7v8.5a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 19.5z" />
  </Svg>
);
export const SearchIcon = () => (
  <Svg>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </Svg>
);
export const BackIcon = () => (
  <Svg>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);
export const ChatIcon = () => (
  <Svg>
    <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16h-8l-4.5 3.5V16H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 5z" />
  </Svg>
);
export const CalendarIcon = () => (
  <Svg>
    <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
    <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
  </Svg>
);
export const BellIcon = () => (
  <Svg>
    <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14zM10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);
export const UserIcon = () => (
  <Svg>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 20c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5" />
  </Svg>
);
export const LockIcon = () => (
  <Svg>
    <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
    <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
  </Svg>
);
export const GearIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Svg>
);
export const ChevronLeftIcon = () => (
  <Svg>
    <path d="M14.5 5.5L8 12l6.5 6.5" />
  </Svg>
);
export const CheckIcon = () => (
  <Svg>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
export const AlertIcon = () => (
  <Svg>
    <path d="M12 4.5l8.5 15h-17z" />
    <path d="M12 10v4M12 16.8v.2" />
  </Svg>
);
export const HalfIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="7.5" />
    <path d="M12 4.5v15a7.5 7.5 0 0 0 0-15z" fill="currentColor" />
  </Svg>
);
export const XIcon = () => (
  <Svg>
    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
  </Svg>
);
export const ClockIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);
export const PlusIcon = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const MinusIcon = () => (
  <Svg>
    <path d="M5 12h14" />
  </Svg>
);
export const BoltIcon = ({ filled = false }: { filled?: boolean }) => (
  <svg className="icon" viewBox="0 0 24 24" width="24" height="24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6z" />
  </svg>
);

export const MenuIcon = () => (
  <Svg>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Svg>
);
export const EditIcon = () => (
  <Svg>
    <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </Svg>
);
export const ShareIcon = () => (
  <Svg>
    <path d="M12 15V4M8 8l4-4 4 4" />
    <path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" />
  </Svg>
);

export const HeartIcon = ({ filled = false }: { filled?: boolean }) => (
  <svg className="icon" viewBox="0 0 24 24" width="24" height="24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
  </svg>
);

export const CommentIcon = () => (
  <Svg>
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5Z" />
  </Svg>
);

export const SendIcon = () => (
  <Svg>
    <path d="M21 4 10.5 14.5" />
    <path d="M21 4l-6.5 17-4-6.5L4 10.5Z" />
  </Svg>
);

export const MoreIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">
    <circle cx="5.5" cy="12" r="1.9" />
    <circle cx="12" cy="12" r="1.9" />
    <circle cx="18.5" cy="12" r="1.9" />
  </svg>
);

export const CropIcon = () => (
  <Svg>
    <path d="M8 6.5 2.5 12 8 17.5" />
    <path d="M16 6.5 21.5 12 16 17.5" />
  </Svg>
);

export const CarouselIcon = () => (
  <Svg>
    <rect x="8" y="3.5" width="12.5" height="12.5" rx="2" />
    <path d="M4 8v10.5A2 2 0 0 0 6 20.5h10.5" />
  </Svg>
);

export const PlusBigIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" focusable="false">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const InfoIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" />
    <path d="M12 7.6h.01" />
  </svg>
);

export const ArrowUpIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 19V5" />
    <path d="m6 11 6-6 6 6" />
  </svg>
);

export const MicIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <path d="M12 18v3" />
  </svg>
);

export const PlayIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
  </svg>
);

export const PauseIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false">
    <rect x="6" y="5" width="4.2" height="14" rx="1.2" />
    <rect x="13.8" y="5" width="4.2" height="14" rx="1.2" />
  </svg>
);

export const TrashIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M4 7h16" />
    <path d="M10 11v6M14 11v6" />
    <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
    <path d="M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7" />
  </svg>
);

/** Ícone do tipo de evento (o círculo no meio da capa). */
export function EventKindIcon({ kind }: { kind: EventKind }) {
  switch (kind) {
    case 'OUTDOOR':
      // Árvore.
      return (
        <Svg>
          <path d="M12 3 7 10h3l-4 6h12l-4-6h3z" />
          <path d="M12 16v5" />
        </Svg>
      );
    case 'SPORT':
      // Troféu.
      return (
        <Svg>
          <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
          <path d="M8 6H5a3 3 0 0 0 3 4" />
          <path d="M16 6h3a3 3 0 0 1-3 4" />
          <path d="M12 13v4" />
          <path d="M8 21h8M9 17h6v4H9z" />
        </Svg>
      );
    case 'SHOW':
      return (
        <Svg>
          <path d="M9 18V6l10-2v12" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="16.5" cy="16" r="2.5" />
        </Svg>
      );
    case 'CINEMA':
      return (
        <Svg>
          <rect x="3" y="8" width="18" height="12" rx="2" />
          <path d="m3 8 3-5h4L7 8" />
          <path d="m10 8 3-5h4l-3 5" />
        </Svg>
      );
    case 'THEATER':
      return (
        <Svg>
          <path d="M4 5h10v6a5 5 0 0 1-10 0z" />
          <path d="M7.5 8.5h.01M10.5 8.5h.01" />
          <path d="M7 12q2 1.6 4 0" />
          <path d="M16 9h4v5a4 4 0 0 1-6.5 3" />
        </Svg>
      );
    case 'EXHIBITION':
      return (
        <Svg>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m21 16-5-5-8 9" />
        </Svg>
      );
    case 'GASTRONOMY':
      return (
        <Svg>
          <path d="M5 3v5a2 2 0 0 0 4 0V3" />
          <path d="M7 3v18" />
          <path d="M17 3c-2 2-3 5-3 8h3" />
          <path d="M17 3v18" />
        </Svg>
      );
    case 'NIGHT':
      return (
        <Svg>
          <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
        </Svg>
      );
    case 'DIGITAL':
      return (
        <Svg>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8" />
          <path d="M12 16v4" />
        </Svg>
      );
    default:
      return (
        <Svg>
          <path d="m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5l-5.4 3 1.2-6-4.5-4.2 6.1-.7z" />
        </Svg>
      );
  }
}

export const MapIcon = () => (
  <Svg>
    <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Z" />
    <path d="M9 4v14M15 6v14" />
  </Svg>
);

export const ChevronDownIcon = () => (
  <Svg>
    <path d="M6 9.5l6 6 6-6" />
  </Svg>
);
export const StarIcon = () => (
  <Svg>
    <path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 3.8Z" />
  </Svg>
);
export const LocationIcon = () => (
  <Svg>
    <path d="M12 21s6.5-6.1 6.5-11A6.5 6.5 0 0 0 5.5 10c0 4.9 6.5 11 6.5 11Z" />
    <circle cx="12" cy="10" r="2.3" />
  </Svg>
);

const Line = ({ children }: { children: ReactNode }) => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

export const ReplyIcon = () => (
  <Line>
    <path d="M9 7 4 12l5 5" />
    <path d="M4 12h10a6 6 0 0 1 6 6v1" />
  </Line>
);

export const PinIcon = () => (
  <Line>
    <path d="M9 4h6l-1 6 3 3H7l3-3z" />
    <path d="M12 13v7" />
  </Line>
);

export const BellOffIcon = () => (
  <Line>
    <path d="M6 9a6 6 0 0 1 9.5-4.9M18 9c0 4 1.5 5.5 2 6.5H8" />
    <path d="M4 15.5c.8-.8 1.7-2 1.9-4.2" />
    <path d="M10 19a2 2 0 0 0 4 0" />
    <path d="M3 3l18 18" />
  </Line>
);

/** Atalho "Instagram" da folha de compartilhar (cartão pronto para Feed/Stories). */
export const InstagramIcon = () => (
  <Line>
    <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" />
  </Line>
);

export const PhotoIcon = () => (
  <Line>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m21 16-5-5-9 8" />
  </Line>
);

export const CameraIcon = () => (
  <Line>
    <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5Z" />
    <circle cx="12" cy="12.5" r="3.4" />
  </Line>
);

export const DownloadIcon = () => (
  <Svg>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" />
  </Svg>
);
export const CopyIcon = () => (
  <Line>
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
  </Line>
);

export const CheckCircleIcon = () => (
  <Line>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12.5 2.8 2.8L16 9.8" />
  </Line>
);

export const UsersIcon = () => (
  <Svg>
    <circle cx="9" cy="9" r="3" />
    <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
    <circle cx="17" cy="8" r="2.4" />
    <path d="M16.5 13.2c2.6.1 4.5 1.8 4.5 4.3" />
  </Svg>
);
export const UserPlusIcon = () => (
  <Svg>
    <circle cx="9.5" cy="8.5" r="3.2" />
    <path d="M3.5 19.5c0-3.2 2.7-5.2 6-5.2 1.3 0 2.5.3 3.4.9" />
    <path d="M18 14v6M15 17h6" />
  </Svg>
);
export const BulbIcon = () => (
  <Svg>
    <path d="M9 18h6M10 21h4" />
    <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />
  </Svg>
);
export const TicketIcon = () => (
  <Svg>
    <path d="M4 8.5V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2.5a2 2 0 0 0 0 4V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-2.5a2 2 0 0 0 0-4z" transform="translate(0 1.5)" />
    <path d="M14 6.5v1.5M14 11v1.5M14 15.5V17" transform="translate(0 0)" />
  </Svg>
);
export const HelpIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.8" />
    <path d="M12 16.8h.01" />
  </Svg>
);
export const ChevronRightIcon = () => (
  <Svg>
    <path d="M9.5 5.5 16 12l-6.5 6.5" />
  </Svg>
);

export const ShieldIcon = () => (
  <Svg>
    <path d="M12 3.2 5 6v5.5c0 4.2 2.9 7.6 7 9.3 4.1-1.7 7-5.100 7-9.300V6l-7-2.800Z" />
    <path d="m9 12 2.2 2.200L15.200 10" />
  </Svg>
);
/** Etiqueta: publicações em que marcaram você. */
export const TagIcon = () => (
  <Svg>
    <path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.700l8.300 8.300a1.400 1.400 0 0 1 0 2l-6.200 6.200a1.400 1.400 0 0 1-2 0Z" />
    <circle cx="8" cy="8" r="1.500" />
  </Svg>
);
export const RefreshIcon = () => (
  <Svg>
    <path d="M19 8a7.500 7.500 0 0 0-13.200-1.500M5 4v3h3" />
    <path d="M5 16a7.500 7.500 0 0 0 13.200 1.500M19 20v-3h-3" />
  </Svg>
);

/** Repostar: duas setas em volta. */
export const RepostIcon = () => (
  <Svg>
    <path d="M17 3l3 3-3 3" />
    <path d="M4 11V9a3 3 0 0 1 3-3h13" />
    <path d="M7 21l-3-3 3-3" />
    <path d="M20 13v2a3 3 0 0 1-3 3H4" />
  </Svg>
);

export const PartyIcon = () => (
  <Svg>
    <path d="m4 20 4.500-12.500 8 8z" />
    <path d="M13 4v2M18 6.500l-1.200 1.200M20 11h-2M9 4.500l.5 1.500" />
  </Svg>
);
export const SunriseIcon = () => (
  <Svg>
    <path d="M4 18h16M7.500 18a4.500 4.500 0 0 1 9 0M12 6v3M5.500 10.500l1.500 1.500M18.500 10.500 17 12" />
  </Svg>
);
export const SunIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400" />
  </Svg>
);
export const MoonIcon = () => (
  <Svg>
    <path d="M19 14.500A7.500 7.500 0 0 1 9.500 5 7.500 7.500 0 1 0 19 14.500Z" />
  </Svg>
);
/** Calendário com um + no canto de baixo: "adicionar à agenda". O canto fica aberto para o + não encostar no desenho. */
export const CalendarPlusIcon = () => (
  <Svg>
    <path d="M18 11.500V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h7M3 10h15M7.500 3v4M13.500 3v4M18.500 14.500v7M15 18h7" />
  </Svg>
);
export const ArrowRightIcon = () => (
  <Svg>
    <path d="M4.500 12h15M14 6.500l5.500 5.500-5.500 5.500" />
  </Svg>
);

/** Alto-falante com som. */
export const VolumeIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" fill="currentColor" />
    <path d="M15.5 9a4 4 0 0 1 0 6" />
    <path d="M18 6.5a7.5 7.5 0 0 1 0 11" />
  </svg>
);

/** Alto-falante cortado: sem som. */
export const VolumeOffIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" fill="currentColor" />
    <path d="M16 9.5l5 5" />
    <path d="M21 9.5l-5 5" />
  </svg>
);
export const ListIcon = () => (
  <Svg>
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  </Svg>
);

/** Rota: dois pontos ligados por um caminho em curva. */
export const RouteIcon = () => (
  <Line>
    <circle cx="6" cy="19" r="2" />
    <circle cx="18" cy="5" r="2" />
    <path d="M8 19h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16" />
  </Line>
);

/** Música (nota dupla). */
export const MusicIcon = () => (
  <Line>
    <path d="M9 18V5.5l11-2V16" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="17" cy="16" r="3" />
  </Line>
);

/** Link (dois elos). */
export const LinkIcon = () => (
  <Line>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Line>
);

/** E-mail (envelope). */
export const MailIcon = () => (
  <Line>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
    <path d="m4 7 8 6 8-6" />
  </Line>
);

/** Balão com telefone, para o atalho de mensagem do WhatsApp. */
export const WhatsAppIcon = () => (
  <Line>
    <path d="M4.5 19.5l1.2-3.6A8 8 0 1 1 8.4 18.5Z" />
    <path d="M9.2 8.6c.2-.4.6-.4.9-.4l.6 1.4c.1.3 0 .5-.2.7l-.4.4a5.5 5.5 0 0 0 3 3l.4-.4c.2-.2.5-.3.7-.2l1.4.6c0 .3 0 .7-.4.9a2.4 2.4 0 0 1-2.3.4 7.2 7.2 0 0 1-4-4 2.4 2.4 0 0 1 .3-2.4Z" />
  </Line>
);

/** Globo, para idioma. */
export const GlobeIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18Z" />
  </Svg>
);

/** Círculo cortado, para pessoas bloqueadas. */
export const BlockIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.6 5.6 12.8 12.8" />
  </Svg>
);

/** Seta saindo da porta, para sair da conta. */
export const LogoutIcon = () => (
  <Svg>
    <path d="M14 4.5H6.5a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5H14" />
    <path d="M10 12h10" />
    <path d="m16.5 8.5 3.5 3.5-3.5 3.5" />
  </Svg>
);

/** Documento, para termos e políticas. */
export const DocIcon = () => (
  <Svg>
    <path d="M14 3.5H7.5A1.5 1.5 0 0 0 6 5v14a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 19V7.5Z" />
    <path d="M14 3.5v4h4" />
    <path d="M9 12.5h6M9 16h6" />
  </Svg>
);

/** Girar a foto 90° (editor de foto do chat). */
export const RotateIcon = () => (
  <Svg>
    <path d="M20 11a8 8 0 1 0-2.34 5.66" />
    <path d="M20 4v7h-7" />
  </Svg>
);
/** Desfazer o último passo. */
export const UndoIcon = () => (
  <Svg>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
);
/** Pincel para desenhar na foto. */
export const BrushIcon = () => (
  <Svg>
    <path d="M18.4 2.6a2 2 0 0 1 2.9 2.9l-8.6 8.6-2.9-2.9z" />
    <path d="M9.1 12.9c-2.2 0-3.6 1.4-3.6 3.6 0 1.4-.9 2.6-2.5 3.1 1.2 1.2 2.9 1.9 4.8 1.9 2.7 0 4.6-2 4.6-4.6z" />
  </Svg>
);
/** Recortar com moldura (cantos em L). */
export const CropFrameIcon = () => (
  <Svg>
    <path d="M6 2v14a2 2 0 0 0 2 2h14" />
    <path d="M18 22V8a2 2 0 0 0-2-2H2" />
  </Svg>
);
