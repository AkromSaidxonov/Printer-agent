import usb from 'usb';

/**
 * Sends raw ESC/POS bytes directly to a USB printer using libusb.
 *
 * Requirements:
 *   - WinUSB driver installed for the target printer via Zadig (zadig.akeo.ie)
 *   - vidHex / pidHex: USB Vendor ID and Product ID in hex (e.g. "1fc9", "2016")
 *
 * This completely bypasses the Windows Spooler and any printer drivers,
 * so Seagull language monitors and port monitors have no effect.
 */
export async function printViaUsbDirect(
  vidHex: string,
  pidHex: string,
  data: Buffer,
  timeoutMs = 30_000,
): Promise<void> {
  const vid = parseInt(vidHex, 16);
  const pid = parseInt(pidHex, 16);

  const device = usb.findByIds(vid, pid);
  if (!device) {
    throw new Error(
      `USB device VID:${vidHex} PID:${pidHex} not found. ` +
      `Printer connected? WinUSB installed via Zadig?`,
    );
  }

  device.open();

  let intf: usb.Interface | null = null;
  try {
    intf = device.interface(0);
    intf.claim();

    const outEndpoint = intf.endpoints.find(
      e => e.direction === 'out',
    ) as usb.OutEndpoint | undefined;

    if (!outEndpoint) {
      throw new Error('No USB bulk-OUT endpoint on interface 0');
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`USB transfer timed out after ${timeoutMs}ms`)),
        timeoutMs,
      );
      outEndpoint.transfer(data, (err) => {
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      });
    });
  } finally {
    if (intf) {
      await new Promise<void>(resolve => (intf as usb.Interface).release(true, () => resolve()));
    }
    try { device.close(); } catch { /* already closed */ }
  }
}

/**
 * Returns true if the USB device is present AND accessible via WinUSB (libusb).
 * Returns false if the device is present but has the original Seagull/vendor driver.
 */
export function isUsbDirectAvailable(vidHex: string, pidHex: string): boolean {
  try {
    const device = usb.findByIds(parseInt(vidHex, 16), parseInt(pidHex, 16));
    if (!device) return false;
    device.open();
    device.close();
    return true;
  } catch {
    return false;
  }
}
