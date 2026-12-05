import { Timestamp } from 'firebase/firestore';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'jasonlim5197@gmail.com';

export const SALES_CAR_MODELS = ['Saga', 'S70 RS', 'S70 NA', 'X50', 'X70', 'X90'] as const;
export type SalesCarModel = string;

export const ALL_CAR_MODELS = ['Saga', 'S70 RS', 'S70 NA', 'X50', 'X70', 'X90', 'eMas'] as const;
export type CarModel = string;

export const SALES_STAGES = ['Booking', 'Pending', 'Request', 'Register', 'Delivered'] as const;
export type SalesStage = (typeof SALES_STAGES)[number];

export const LEAD_SOURCES = ['Walk In', 'Social Media', 'Roadshow', 'Referral'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STATUSES = ['Cold', 'Warm', 'Hot'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const BOOKING_STAGES = [
  'Pending Documents',
  'Request Stock',
  'LOU Date',
  'Allocation',
  'Pre-Delivery',
  'Delivered',
] as const;
export type BookingStage = (typeof BOOKING_STAGES)[number];

export const TASK_CATEGORIES = [
  'Test Drive Appointment',
  'Roadshow',
  'Video Shooting',
  'Video Upload Date',
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const TASK_STATUSES = ['Pending', 'In Progress', 'Completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const USER_ROLES = ['Admin', 'Manager', 'Sales Advisor'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const REMINDER_TYPES = [
  'Insurance 30d',
  'Insurance 14d',
  'Insurance 7d',
  'Road Tax',
  'Lead Follow Up',
  'Booking Follow Up',
  'Task',
] as const;
export type ReminderType = (typeof REMINDER_TYPES)[number];

export const MONTHS = [
  { value: 1, label: 'January', short: 'Jan' },
  { value: 2, label: 'February', short: 'Feb' },
  { value: 3, label: 'March', short: 'Mar' },
  { value: 4, label: 'April', short: 'Apr' },
  { value: 5, label: 'May', short: 'May' },
  { value: 6, label: 'June', short: 'Jun' },
  { value: 7, label: 'July', short: 'Jul' },
  { value: 8, label: 'August', short: 'Aug' },
  { value: 9, label: 'September', short: 'Sep' },
  { value: 10, label: 'October', short: 'Oct' },
  { value: 11, label: 'November', short: 'Nov' },
  { value: 12, label: 'December', short: 'Dec' },
] as const;

export type MenuId =
  | 'dashboard'
  | 'sales-report'
  | 'vip-customers'
  | 'trade-in'
  | 'leads'
  | 'bookings'
  | 'todo'
  | 'account-profile';

export type DataScopeFilter = 'all' | 'actual' | 'demo';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  branch?: string;
  role: UserRole;
  isActive: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TeamMember {
  uid: string;
  displayName: string;
  branch?: string;
  role: UserRole;
  isActive: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SalesReportEntry {
  id: string;
  orderRef: string;
  year: number;
  month: number;
  model: SalesCarModel;
  stage: SalesStage;
  quantity: number;
  customerName?: string;
  advisorName?: string;
  assignedAdvisorId: string;
  ownerId: string;
  visibleToUids: string[];
  remarks?: string;
  isDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DriveFileMeta {
  fileId: string;
  fileName: string;
  docType: 'Geran' | 'Insurance Policy';
  webViewLink: string;
  mimeType: string;
  uploadedAt: string;
}

export interface VipCustomer {
  id: string;
  customerName: string;
  phoneNumber: string;
  email?: string;
  registrationDate?: string;
  carModel: CarModel;
  carPlateNumber: string;
  insuranceExpiryDate: string;
  roadTaxExpiryDate: string;
  remarks?: string;
  driveFiles?: DriveFileMeta[];
  calendarSyncedAt?: string;
  assignedAdvisorId: string;
  assignedAdvisorName?: string;
  ownerId: string;
  visibleToUids: string[];
  isDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TradeInDetails {
  hasTradeIn: boolean;
  specification: string;
  year: string;
  mileage: string;
  outstandingLoan: string;
}

export interface FollowUpNote {
  date: string;
  note: string;
  byName: string;
}

export interface Lead {
  id: string;
  customerName: string;
  phone: string;
  leadSource: LeadSource;
  modelInterest: CarModel;
  tradeIn?: TradeInDetails;
  testDrive: 'Yes' | 'No';
  occupation?: string;
  location?: string;
  expectedPurchaseDate?: string;
  competitor?: string;
  nextFollowUpDate?: string;
  leadStatus: LeadStatus;
  remarks?: string;
  followUpHistory?: FollowUpNote[];
  convertedBookingId?: string;
  assignedAdvisorId: string;
  assignedAdvisorName?: string;
  ownerId: string;
  visibleToUids: string[];
  isDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type StepStatus = 'Pending' | 'In Progress' | 'Completed';
export type DocumentVerificationStatus = 'Pending' | 'Approved';

export interface Booking {
  id: string;
  leadId?: string;
  customerName: string;
  phone?: string;
  carModel: CarModel;
  carNumber?: string;
  tradeIn?: string;
  pendingDocuments?: {
    documentCollection: StepStatus;
    documentVerification: DocumentVerificationStatus | StepStatus;
    agreementSigning: StepStatus;
    date?: string;
    remarks?: string;
  };
  requestStock?: {
    status: StepStatus;
    date?: string;
    remarks?: string;
  };
  louDate?: {
    status: StepStatus;
    date?: string;
    remarks?: string;
  };
  allocation?: {
    status: StepStatus;
    date?: string;
    chassisNo?: string;
    remarks?: string;
  };
  preDelivery?: {
    pdc: boolean;
    freeGift: boolean;
    ucm: boolean;
    tinted: boolean;
    date?: string;
    remarks?: string;
  };
  delivery?: {
    status: StepStatus;
    deliveryDate?: string;
    completedDetails?: string;
    remarks?: string;
  };
  nextFollowUpDate?: string;
  currentStage: BookingStage;
  advisorNotifiedAt?: string;
  convertedVipId?: string;
  assignedAdvisorId: string;
  assignedAdvisorName?: string;
  ownerId: string;
  visibleToUids: string[];
  isDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Task {
  id: string;
  title: string;
  category: TaskCategory;
  dateTime: string;
  customerContact?: string;
  location?: string;
  assignedPersonId: string;
  assignedPersonName?: string;
  reminderMinutes?: number;
  status: TaskStatus;
  remarks?: string;
  googleCalendarEventId?: string;
  googleCalendarHtmlLink?: string;
  ownerId: string;
  visibleToUids: string[];
  isDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Reminder {
  id: string;
  type: ReminderType;
  targetId: string;
  targetCollection: 'vipCustomers' | 'leads' | 'bookings' | 'tasks';
  title: string;
  customerName?: string;
  carPlateNumber?: string;
  dueDate: string;
  daysBefore?: number;
  status: 'Pending' | 'Notified' | 'Completed';
  googleCalendarEventId?: string;
  googleCalendarHtmlLink?: string;
  assignedAdvisorId: string;
  ownerId: string;
  visibleToUids: string[];
  isDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CustomCarModel {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TradeInRecord {
  id: string;
  model: string;
  spec: string;
  year: string;
  platform: string;
  offerPrice: number;
  profit: number;
  assignedAdvisorId: string;
  assignedAdvisorName?: string;
  ownerId: string;
  visibleToUids: string[];
  isDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
