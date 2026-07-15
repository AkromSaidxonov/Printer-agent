import {
  ThermalPrinter,
  PrinterTypes,
  CharacterSet,
  BreakLine,
} from 'node-thermal-printer';
import { ReceiptData, ReceiptType, PaymentMethod, RepairOrderJob } from '../types';

const PAPER_WIDTH = 48;

function pad(str: string, width: number, align: 'left' | 'right' | 'center' = 'left'): string {
  const s = String(str);
  if (s.length >= width) return s.slice(0, width);
  const spaces = width - s.length;
  if (align === 'right') return ' '.repeat(spaces) + s;
  if (align === 'center') {
    const left = Math.floor(spaces / 2);
    return ' '.repeat(left) + s + ' '.repeat(spaces - left);
  }
  return s + ' '.repeat(spaces);
}

function formatMoney(amount: number): string {
  return amount.toLocaleString('uz-UZ');
}

export class ReceiptBuilder {
  private printer: ThermalPrinter;

  constructor() {
    // Interface is required by the constructor but we never call execute() —
    // we use getData() to retrieve the raw ESC/POS buffer and send it ourselves
    // via Windows Spooler (windows-print.ts). Any interface string is acceptable here.
    this.printer = new ThermalPrinter({
      type: PrinterTypes.EPSON,
      interface: 'tcp://127.0.0.1:9999',
      characterSet: CharacterSet.PC857_TURKISH,
      breakLine: BreakLine.WORD,
      removeSpecialCharacters: false,
      lineCharacter: '-',
    });
  }

  async build(data: ReceiptData, receiptType: ReceiptType): Promise<void> {
    this.buildHeader(data);
    this.buildOrderInfo(data, receiptType);
    this.buildItems(data);
    this.buildTotals(data);
    this.buildPaymentInfo(data);
    this.buildCustomerInfo(data);
    this.buildFooter(data);
  }

  /**
   * Returns the raw ESC/POS byte buffer ready to be sent to the printer.
   * Call this AFTER build().
   */
  getBuffer(): Buffer {
    const raw = this.printer.getBuffer();
    let buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as unknown as Uint8Array);
    // node-thermal-printer's cut() appends ESC @ (0x1B 0x40) after GS V via
    // initHardware().  The ESC @ comment in epson-config.js says "Clear data
    // in buffer and reset modes".  On USB printers the entire job arrives in
    // one bulk transfer, so the printer may clear its buffer on ESC @ before
    // it has a chance to print the preceding content.  Strip it.
    while (buf.length >= 2 &&
           buf[buf.length - 2] === 0x1B &&
           buf[buf.length - 1] === 0x40) {
      buf = buf.slice(0, buf.length - 2);
    }
    return buf;
  }

  /**
   * Builds a repair-shop order ("talon") receipt — a different domain from
   * the POS sale receipt above (device repair job, not a product sale).
   */
  async buildRepairTalon(job: RepairOrderJob): Promise<void> {
    this.buildRepairHeader(job);
    this.buildRepairClientInfo(job);
    this.buildRepairDeviceInfo(job);
    this.buildRepairServices(job);
    this.buildRepairTotal(job);
    this.buildRepairFooter(job);
  }

  private static readonly STATUS_LABELS: Record<string, string> = {
    PENDING: 'KUTILMOQDA',
    IN_PROGRESS: 'JARAYONDA',
    COMPLETED: 'BAJARILDI',
    CANCELLED: 'BEKOR QILINDI',
  };

  private buildRepairHeader(job: RepairOrderJob): void {
    const p = this.printer;
    const statusLabel = ReceiptBuilder.STATUS_LABELS[job.orderStatus] ?? job.orderStatus;

    p.alignCenter();
    p.bold(true);
    p.setTextDoubleHeight();
    p.println("TA'MIRLASH TALONI");
    p.setTextNormal();
    p.bold(false);

    p.println(`# ${job.id.slice(0, 8).toUpperCase()}`);
    p.println(new Date().toLocaleString('uz-UZ'));

    p.newLine();
    p.bold(true);
    p.println(`[ ${statusLabel} ]`);
    p.bold(false);

    p.drawLine();
  }

  private buildRepairClientInfo(job: RepairOrderJob): void {
    const p = this.printer;
    const { client } = job;

    p.alignLeft();
    p.bold(true);
    p.println('MIJOZ');
    p.bold(false);
    p.println(client.fullName);
    p.println(client.phone);
    if (client.comments) p.println(`Izoh: ${client.comments}`);

    p.drawLine();
  }

  private buildRepairDeviceInfo(job: RepairOrderJob): void {
    const p = this.printer;
    const labelW = 14;

    const row = (label: string, value?: string | null): void => {
      if (!value) return;
      p.println(pad(label, labelW) + value);
    };

    p.alignLeft();
    p.bold(true);
    p.println('QURILMA');
    p.bold(false);

    row('Brend:', job.deviceBrand);
    row('Model:', job.deviceModel);
    row('Rang:', job.deviceColor);
    row('IMEI:', job.imei);
    row('Jihozlar:', job.deviceEquipment);

    p.drawLine();
  }

  private buildRepairServices(job: RepairOrderJob): void {
    const p = this.printer;
    const nameWidth = PAPER_WIDTH - 12;

    p.alignLeft();
    p.bold(true);
    p.println('XIZMATLAR');
    p.bold(false);

    for (const item of job.services) {
      const name = item.service?.name ?? '-';
      const label = name.length > nameWidth ? name.slice(0, nameWidth - 1) + '…' : name;
      p.println(pad(label, nameWidth) + pad(formatMoney(item.price), 12, 'right'));
      if (item.comment) p.println(`  ${item.comment}`);
    }

    if (job.usedProducts.length > 0) {
      p.newLine();
      p.bold(true);
      p.println('EHTIYOT QISMLAR');
      p.bold(false);
      for (const part of job.usedProducts) {
        const name = part.name ?? '-';
        const label = name.length > nameWidth ? name.slice(0, nameWidth - 1) + '…' : name;
        const qty = part.quantity ? `x${part.quantity}` : '';
        p.println(pad(`${label} ${qty}`.trim(), nameWidth) + pad(formatMoney(part.price ?? 0), 12, 'right'));
      }
    }

    p.drawLine();
  }

  private buildRepairTotal(job: RepairOrderJob): void {
    const p = this.printer;
    const labelW = PAPER_WIDTH - 12;

    p.println('='.repeat(PAPER_WIDTH));
    p.bold(true);
    p.setTextDoubleHeight();
    p.println(pad('JAMI:', labelW) + pad(formatMoney(job.totalAmount), 12, 'right'));
    p.setTextNormal();
    p.bold(false);
    p.drawLine();
  }

  private buildRepairFooter(job: RepairOrderJob): void {
    const p = this.printer;

    p.alignLeft();
    if (job.comments) p.println(`Izoh: ${job.comments}`);

    p.alignCenter();
    if (job.talonUrl) {
      p.newLine();
      p.printQR(job.talonUrl, { cellSize: 6, correction: 'M', model: 2 });
      p.println('Talonni onlayn ko\'rish uchun skanerlang');
      p.newLine();
    }

    p.bold(true);
    p.println("Xizmatimizdan foydalanganingiz uchun rahmat!");
    p.bold(false);

    p.newLine();
    p.newLine();
    p.newLine();
    p.cut();
  }

  private buildHeader(data: ReceiptData): void {
    const p = this.printer;

    p.alignCenter();
    p.bold(true);
    p.setTextDoubleHeight();
    p.println(data.companyName);
    p.setTextNormal();
    p.bold(false);

    if (data.address) p.println(data.address);
    if (data.phone)   p.println(data.phone);
    if (data.website) p.println(data.website);

    p.drawLine();
  }

  private buildOrderInfo(data: ReceiptData, receiptType: ReceiptType): void {
    const p = this.printer;

    p.alignCenter();
    p.bold(true);
    p.println(receiptType === ReceiptType.REFUND ? 'QAYTARISH' : 'CHEK');
    p.bold(false);

    p.alignLeft();
    p.println(`Chek #:    ${data.orderNumber}`);
    p.println(`Sana:      ${data.createdAt}`);
    p.println(`Kassir:    ${data.cashierName}`);
    if (data.shiftId) p.println(`Smena:     ${data.shiftId}`);

    p.drawLine();
  }

  private buildItems(data: ReceiptData): void {
    const p = this.printer;
    const nameWidth = PAPER_WIDTH - 16;

    p.alignLeft();
    p.bold(true);
    p.println(pad('Mahsulot', nameWidth) + pad('Miqdor', 8, 'right') + pad('Summa', 8, 'right'));
    p.bold(false);
    p.println('-'.repeat(PAPER_WIDTH));

    for (const item of data.items) {
      const name = item.name.length > nameWidth
        ? item.name.slice(0, nameWidth - 1) + '…'
        : item.name;

      p.println(
        pad(name, nameWidth) +
        pad(`x${item.quantity}`, 8, 'right') +
        pad(formatMoney(item.totalPrice), 8, 'right'),
      );

      if (item.quantity > 1) {
        p.println(pad(`  ${formatMoney(item.unitPrice)} x ${item.quantity}`, PAPER_WIDTH));
      }
      if (item.discount && item.discount > 0) {
        p.println(pad(`  Chegirma: -${formatMoney(item.discount)}`, PAPER_WIDTH));
      }
    }

    p.drawLine();
  }

  private buildTotals(data: ReceiptData): void {
    const p = this.printer;
    const { totals } = data;
    const labelW = PAPER_WIDTH - 12;

    const row = (label: string, value: string): void => {
      p.println(pad(label, labelW) + pad(value, 12, 'right'));
    };

    row('Jami (chegirmasiz):', formatMoney(totals.subtotal));
    if (totals.discount > 0) row('Chegirma:', `-${formatMoney(totals.discount)}`);
    if (totals.vat > 0)      row('QQS:', formatMoney(totals.vat));

    p.println('='.repeat(PAPER_WIDTH));
    p.bold(true);
    p.setTextDoubleHeight();
    row('JAMI:', formatMoney(totals.total));
    p.setTextNormal();
    p.bold(false);

    if (totals.paid  !== undefined && totals.paid  > 0) row('Berildi:', formatMoney(totals.paid));
    if (totals.change !== undefined && totals.change > 0) row('Qaytim:',  formatMoney(totals.change));

    p.drawLine();
  }

  private buildPaymentInfo(data: ReceiptData): void {
    const labels: Record<PaymentMethod, string> = {
      [PaymentMethod.CASH]:     'Naqd',
      [PaymentMethod.CARD]:     'Karta',
      [PaymentMethod.MIXED]:    'Aralash',
      [PaymentMethod.TRANSFER]: "Bank o'tkazmasi",
    };
    this.printer.println(`To'lov:    ${labels[data.paymentMethod] ?? data.paymentMethod}`);
    this.printer.drawLine();
  }

  private buildCustomerInfo(data: ReceiptData): void {
    const { customer } = data;
    if (!customer) return;
    const p = this.printer;

    if (customer.name || customer.phone) {
      p.alignLeft();
      if (customer.name)           p.println(`Mijoz:     ${customer.name}`);
      if (customer.phone)          p.println(`Tel:       ${customer.phone}`);
      if (customer.loyaltyPoints !== undefined) {
        p.println(`Bonus:     ${customer.loyaltyPoints} ball`);
      }
      p.drawLine();
    }
  }

  private buildFooter(data: ReceiptData): void {
    const p = this.printer;

    p.alignCenter();

    if (data.qrCodeData) {
      p.newLine();
      p.printQR(data.qrCodeData, { cellSize: 6, correction: 'M', model: 2 });
      p.newLine();
    }

    if (data.barcode) {
      p.printBarcode(data.barcode, 73, { hriPos: 2, hriFont: 0, width: 2, height: 80 });
      p.newLine();
    }

    p.bold(true);
    p.println(data.footerMessage ?? 'Xarid uchun rahmat!');
    p.bold(false);

    if (data.website) p.println(data.website);

    p.newLine();
    p.newLine();
    p.newLine();
    p.cut();

    if (data.openCashDrawer) {
      p.openCashDrawer();
    }
  }
}
