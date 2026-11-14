import {
  BadgeCheck,
  Banknote,
  Boxes,
  Briefcase,
  Building2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Droplets,
  Factory,
  FileText,
  Gauge,
  GraduationCap,
  Handshake,
  CircleHelp,
  House,
  IndianRupee,
  Layers,
  MapPin,
  MessageCircle,
  Package,
  Palette,
  PenTool,
  Phone,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  Ruler,
  Scissors,
  Search,
  ShieldCheck,
  Shirt,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Spool,
  Star,
  Sun,
  Tag,
  Tags,
  Thermometer,
  Truck,
  Users,
  Wallet,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import type { IconName } from '@/lib/pagebuilder/types';

const ICONS: Record<IconName, LucideIcon> = {
  factory: Factory,
  scissors: Scissors,
  shirt: Shirt,
  ruler: Ruler,
  package: Package,
  truck: Truck,
  'badge-check': BadgeCheck,
  'shield-check': ShieldCheck,
  'indian-rupee': IndianRupee,
  layers: Layers,
  palette: Palette,
  tag: Tag,
  tags: Tags,
  receipt: Receipt,
  clock: Clock,
  'map-pin': MapPin,
  phone: Phone,
  'message-circle': MessageCircle,
  'file-text': FileText,
  search: Search,
  'shopping-cart': ShoppingCart,
  'credit-card': CreditCard,
  home: House,
  'clipboard-check': ClipboardCheck,
  sparkles: Sparkles,
  users: Users,
  building: Building2,
  'graduation-cap': GraduationCap,
  briefcase: Briefcase,
  handshake: Handshake,
  gauge: Gauge,
  droplets: Droplets,
  sun: Sun,
  wind: Wind,
  thermometer: Thermometer,
  star: Star,
  boxes: Boxes,
  'pen-tool': PenTool,
  printer: Printer,
  needle: Spool,
  wallet: Wallet,
  banknote: Banknote,
  'qr-code': QrCode,
  smartphone: Smartphone,
  'rotate-ccw': RotateCcw,
  'help-circle': CircleHelp,
};

export function BlockIcon({ name, className }: { name: IconName; className?: string }) {
  const Icon = ICONS[name] ?? Sparkles;
  return <Icon className={className} aria-hidden="true" strokeWidth={1.5} />;
}

/* Brand marks (lucide no longer ships them). Simple, single-colour, currentColor. */
type SvgProps = { className?: string };
const svg = (path: React.ReactNode) =>
  function BrandIcon({ className }: SvgProps) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
        {path}
      </svg>
    );
  };

export const WhatsAppIcon = svg(
  <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.9-4.45 9.9-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 1.67c2.2 0 4.27.86 5.83 2.42a8.2 8.2 0 0 1 2.41 5.83c0 4.54-3.7 8.24-8.25 8.24a8.2 8.2 0 0 1-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.25 8.26-8.25Zm-3.53 4.6c-.16 0-.43.06-.66.31-.22.25-.87.85-.87 2.07 0 1.22.89 2.4 1.01 2.57.13.16 1.75 2.67 4.24 3.74.59.26 1.05.41 1.41.52.6.19 1.14.16 1.57.1.48-.07 1.47-.6 1.68-1.18.2-.58.2-1.08.14-1.18-.06-.1-.23-.16-.48-.29-.25-.12-1.47-.72-1.7-.8-.22-.09-.39-.13-.55.12-.17.25-.64.8-.78.97-.15.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.11-.5.11-.12.25-.3.37-.44.13-.15.17-.25.25-.42.09-.16.04-.31-.02-.43-.06-.13-.55-1.34-.76-1.84-.2-.48-.4-.42-.55-.43h-.49Z" />,
);
export const InstagramIcon = svg(
  <path d="M12 2.2c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.21 15.58 2.2 15.2 2.2 12s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.42 2.21 8.8 2.2 12 2.2Zm0 4.86a4.94 4.94 0 1 0 0 9.88 4.94 4.94 0 0 0 0-9.88Zm0 8.15a3.2 3.2 0 1 1 0-6.42 3.2 3.2 0 0 1 0 6.42Zm6.29-8.35a1.15 1.15 0 1 1-2.3 0 1.15 1.15 0 0 1 2.3 0Z" />,
);
export const FacebookIcon = svg(
  <path d="M22 12a10 10 0 1 0-11.56 9.88v-6.99H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.78-3.89 1.09 0 2.24.2 2.24.2v2.46H15.2c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.89h-2.34v6.99A10 10 0 0 0 22 12Z" />,
);
export const LinkedinIcon = svg(
  <path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12Zm1.78 13.02H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z" />,
);
export const YoutubeIcon = svg(
  <path d="M23.5 6.2a3 3 0 0 0-2.12-2.13C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.52A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.12 2.13c1.88.52 9.38.52 9.38.52s7.5 0 9.38-.52a3 3 0 0 0 2.12-2.13A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8ZM9.55 15.57V8.43L15.82 12l-6.27 3.57Z" />,
);
