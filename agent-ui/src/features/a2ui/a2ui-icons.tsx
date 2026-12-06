import {
  Activity, Antenna, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Award, Battery, Bed, Bell, BellOff, Bike, Bluetooth,
  Book, Bookmark, Bot, Box, Boxes, Brain, Bug, Building2, Bus, Cable, Calculator, Calendar, Camera, Car, ChartLine,
  CircleCheck, CircleHelp, CircleUser, CircleX, Clipboard, Clock, Cloud, CloudRain, Code, Coffee, Cog, Coins,
  Cpu, CreditCard, Database, DollarSign, Download, Droplet, Ellipsis, EllipsisVertical, ExternalLink, Eye, EyeOff,
  Factory, FastForward, FileText, Filter, Flag, Flame, Folder, Frown, Gamepad2, Gauge, Gift, GitBranch, Globe,
  GraduationCap, Handshake, HardDrive, Headphones, Headset, Heart, HeartOff, History, Hourglass, House, Image, Info,
  Key, Landmark, Laptop, Layers, LayoutGrid, Leaf, Lightbulb, Link, List, Lock, LockOpen, Mail, Map as MapIcon, MapPin,
  Medal, Menu, MessageSquare, Mic, Minus, Monitor, Moon, Mountain, Music, Network, Package, Paperclip, Pause, Pencil,
  Percent, Phone, PiggyBank, Plane, Play, Plug, Plus, Power, Printer, RadioTower, Receipt, RefreshCw, Rewind, Rocket,
  Router, Ruler, Satellite, Scale, Search, Send, Server, Settings, Share2, Signal, Shield, ShieldCheck, Ship, ShoppingCart,
  SkipBack, SkipForward, Smartphone, Smile, Snowflake, Sparkles, Sprout, Square, Star, StarHalf, StarOff, Stethoscope,
  Store, Sun, Tag, Target, Terminal, Thermometer, ThumbsDown, ThumbsUp, Timer, Train, Trash2, TrendingDown, TrendingUp,
  TriangleAlert, Trophy, Truck, Tv, Umbrella, Upload, User, Users, Utensils, Video, Volume, Volume1, Volume2, VolumeX,
  Wallet, Waves, Wifi, Wind, Workflow, Wrench, X, Zap, type LucideIcon
} from "lucide-react";
import { portalIconName, type PORTAL_ICON_NAMES } from "./a2ui-portal-components";

/** The lucide icon behind each portal icon name (`PORTAL_ICON_NAMES`). */
export const PORTAL_ICONS: Record<(typeof PORTAL_ICON_NAMES)[number], LucideIcon> = {
  "radio-tower": RadioTower, antenna: Antenna, wifi: Wifi, signal: Signal, satellite: Satellite, bluetooth: Bluetooth,
  server: Server, cpu: Cpu, "hard-drive": HardDrive, network: Network, router: Router, cable: Cable, plug: Plug,
  power: Power, zap: Zap, battery: Battery, monitor: Monitor, tv: Tv, smartphone: Smartphone, laptop: Laptop,
  headphones: Headphones, mic: Mic, camera: Camera, video: Video, image: Image, music: Music, printer: Printer,
  database: Database, cloud: Cloud, box: Box, boxes: Boxes, package: Package, workflow: Workflow, "git-branch": GitBranch,
  code: Code, terminal: Terminal, bug: Bug, settings: Settings, cog: Cog, wrench: Wrench, ruler: Ruler,
  calculator: Calculator, gauge: Gauge, activity: Activity, thermometer: Thermometer,
  clock: Clock, timer: Timer, hourglass: Hourglass, history: History, calendar: Calendar, globe: Globe, map: MapIcon,
  "map-pin": MapPin, house: House, building: Building2, factory: Factory, store: Store, landmark: Landmark,
  user: User, users: Users, "circle-user": CircleUser, headset: Headset, message: MessageSquare, mail: Mail,
  phone: Phone, send: Send, share: Share2, bell: Bell, "bell-off": BellOff, handshake: Handshake, smile: Smile,
  frown: Frown, "thumbs-up": ThumbsUp, "thumbs-down": ThumbsDown,
  dollar: DollarSign, coins: Coins, wallet: Wallet, "credit-card": CreditCard, receipt: Receipt, percent: Percent,
  "piggy-bank": PiggyBank, cart: ShoppingCart, tag: Tag, gift: Gift, scale: Scale, chart: ChartLine,
  "trending-up": TrendingUp, "trending-down": TrendingDown, target: Target, flag: Flag, award: Award, medal: Medal,
  trophy: Trophy,
  book: Book, bookmark: Bookmark, "graduation-cap": GraduationCap, file: FileText, folder: Folder, clipboard: Clipboard,
  paperclip: Paperclip, lightbulb: Lightbulb, brain: Brain, bot: Bot, sparkles: Sparkles, eye: Eye, "eye-off": EyeOff,
  search: Search, filter: Filter, list: List, grid: LayoutGrid, layers: Layers, shield: Shield,
  "shield-check": ShieldCheck, lock: Lock, "lock-open": LockOpen, key: Key,
  check: CircleCheck, "circle-check": CircleCheck, "circle-x": CircleX, x: X, alert: TriangleAlert, info: Info,
  help: CircleHelp, plus: Plus, minus: Minus, pencil: Pencil, trash: Trash2, download: Download, upload: Upload,
  refresh: RefreshCw, "external-link": ExternalLink, link: Link, "arrow-left": ArrowLeft, "arrow-right": ArrowRight,
  "arrow-up": ArrowUp, "arrow-down": ArrowDown, menu: Menu, "more-vertical": EllipsisVertical, "more-horizontal": Ellipsis,
  star: Star, "star-half": StarHalf, "star-off": StarOff, heart: Heart, "heart-off": HeartOff,
  play: Play, pause: Pause, stop: Square, rewind: Rewind, "fast-forward": FastForward, "skip-back": SkipBack,
  "skip-forward": SkipForward, volume: Volume, "volume-1": Volume1, "volume-2": Volume2, "volume-x": VolumeX,
  car: Car, bus: Bus, train: Train, plane: Plane, ship: Ship, bike: Bike, truck: Truck, rocket: Rocket,
  stethoscope: Stethoscope, coffee: Coffee, utensils: Utensils, bed: Bed, gamepad: Gamepad2, leaf: Leaf, sprout: Sprout,
  mountain: Mountain, waves: Waves, sun: Sun, moon: Moon, "cloud-rain": CloudRain, snowflake: Snowflake,
  droplet: Droplet, wind: Wind, flame: Flame, umbrella: Umbrella
};


/** The lucide icon for a name (lucide or Material), or null when unknown. */
export function portalIcon(raw: unknown): LucideIcon | null {
  const name = portalIconName(raw);
  return name ? PORTAL_ICONS[name] : null;
}
