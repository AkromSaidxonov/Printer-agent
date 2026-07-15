export enum ReceiptType {
  SALE = 'SALE',
  REFUND = 'REFUND',
  TEST = 'TEST',
  SHIFT_OPEN = 'SHIFT_OPEN',
  SHIFT_CLOSE = 'SHIFT_CLOSE',
  REPORT = 'REPORT',
}

export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  MIXED = 'MIXED',
  TRANSFER = 'TRANSFER',
}

export enum PrintJobStatus {
  PENDING = 'PENDING',
  PRINTING = 'PRINTING',
  DONE = 'DONE',
  FAILED = 'FAILED',
  RETRYING = 'RETRYING',
}

export interface ReceiptItem {
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  discount?: number;
}

export interface ReceiptCustomer {
  name?: string;
  phone?: string;
  loyaltyPoints?: number;
}

export interface ReceiptTotals {
  subtotal: number;
  discount: number;
  vat: number;
  total: number;
  paid?: number;
  change?: number;
}

export interface ReceiptData {
  companyName: string;
  address?: string;
  phone?: string;
  website?: string;
  logoBase64?: string;

  orderNumber: string;
  cashierName: string;
  createdAt: string;
  shiftId?: string;

  items: ReceiptItem[];
  totals: ReceiptTotals;

  customer?: ReceiptCustomer;
  paymentMethod: PaymentMethod;

  qrCodeData?: string;
  barcode?: string;
  footerMessage?: string;

  openCashDrawer?: boolean;
}

export interface PrintJob {
  id: string;
  branchId: string;
  printerId: string;
  receiptType: ReceiptType;
  receiptData: ReceiptData;
  copies: number;
  priority: number;
  createdAt: string;
}

/** Raw bytes job — TSPL for labels, raw ESC/POS, or any printer language. */
export interface RawJob {
  id: string;
  data: string;   // base64-encoded bytes
  copies: number;
}

/** File print job — PDF or image fetched from URL and printed via Windows. */
export interface FileJob {
  id: string;
  url: string;
  printerName?: string;
  copies: number;
}

/** Client of a repair-shop order (talon). */
export interface RepairOrderClient {
  id: string;
  fullName: string;
  phone: string;
  comments?: string | null;
}

/** A single service line performed on a repair order. */
export interface RepairOrderServiceItem {
  id: string;
  price: number;
  comment?: string | null;
  service: {
    id: string;
    name: string;
    salePrice: number;
  };
}

/** A spare part / product consumed on a repair order. */
export interface RepairOrderUsedProduct {
  id: string;
  name?: string;
  quantity?: number;
  price?: number;
}

/**
 * Repair-shop order ("talon") job — sent flat (no `job` wrapper) on
 * printer:print by the client-orders backend. Distinct domain from the
 * POS sale receipt (`PrintJob`/`ReceiptData`) above.
 */
export interface RepairOrderJob {
  id: string;
  imei?: string | null;
  deviceBrand?: string | null;
  deviceModel?: string | null;
  deviceColor?: string | null;
  deviceExterior?: string | null;
  deviceEquipment?: string | null;
  orderStatus: string;
  comments?: string | null;
  totalAmount: number;
  client: RepairOrderClient;
  services: RepairOrderServiceItem[];
  usedProducts: RepairOrderUsedProduct[];
  talonUrl?: string;
  copies?: number;
}

export interface PrintResult {
  jobId: string;
  success: boolean;
  printedAt?: string;
  errorCode?: PrintErrorCode;
  errorMessage?: string;
  attempts: number;
}

export enum PrintErrorCode {
  NO_PRINTER = 'NO_PRINTER',
  PRINTER_OFFLINE = 'PRINTER_OFFLINE',
  PAPER_OUT = 'PAPER_OUT',
  USB_DISCONNECTED = 'USB_DISCONNECTED',
  LAN_DISCONNECTED = 'LAN_DISCONNECTED',
  INVALID_DATA = 'INVALID_DATA',
  ESC_POS_ERROR = 'ESC_POS_ERROR',
  TIMEOUT = 'TIMEOUT',
  UNKNOWN = 'UNKNOWN',
}
