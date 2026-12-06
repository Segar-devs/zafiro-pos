import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

import * as SecureStore from '@/lib/secure-store';

/**
 * Impresión térmica ESC/POS por Bluetooth clásico (SPP).
 *
 * El módulo nativo solo abre el socket; los bytes ESC/POS se arman aquí para
 * poder ajustar el ticket sin recompilar.
 */
interface PrinterNative {
  listDevices(): Promise<{ name: string; address: string }[]>;
  connect(address: string): Promise<boolean>;
  print(base64: string): Promise<boolean>;
  disconnect(): Promise<boolean>;
  isConnected(): Promise<boolean>;
}

const native = NativeModules.ZafiroPrinter as PrinterNative | undefined;

export interface PrinterDevice {
  name: string;
  address: string;
}

export function isPrinterAvailable(): boolean {
  return Boolean(native && typeof native.connect === 'function');
}

async function ensurePermission(): Promise<void> {
  if (Platform.OS !== 'android') {
    throw new Error('La impresión solo está disponible en Android.');
  }
  if (typeof Platform.Version === 'number' && Platform.Version < 31) {
    return;
  }
  const granted = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    {
      title: 'Permiso de Bluetooth',
      message: 'Zafiro POS necesita Bluetooth para enviar el ticket a la impresora.',
      buttonPositive: 'Permitir',
      buttonNegative: 'Cancelar',
    },
  );
  if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new Error('Permiso de Bluetooth denegado.');
  }
}

export async function listPrinters(): Promise<PrinterDevice[]> {
  if (!native) {
    throw new Error('La impresión no está disponible en este dispositivo.');
  }
  await ensurePermission();
  return native.listDevices();
}

export async function connectPrinter(address: string): Promise<void> {
  if (!native) {
    throw new Error('La impresión no está disponible en este dispositivo.');
  }
  await ensurePermission();
  await native.connect(address);
}

export async function disconnectPrinter(): Promise<void> {
  if (native) {
    await native.disconnect().catch(() => undefined);
  }
}

const KEY_ADDRESS = 'posapp.printer.address';
const KEY_NAME = 'posapp.printer.name';

export async function getSavedPrinter(): Promise<PrinterDevice | null> {
  const address = await SecureStore.getItemAsync(KEY_ADDRESS);
  const name = await SecureStore.getItemAsync(KEY_NAME);
  return address ? { address, name: name ?? 'Impresora' } : null;
}

export async function savePrinter(device: PrinterDevice): Promise<void> {
  await SecureStore.setItemAsync(KEY_ADDRESS, device.address);
  await SecureStore.setItemAsync(KEY_NAME, device.name);
}

export async function clearSavedPrinter(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_ADDRESS);
  await SecureStore.deleteItemAsync(KEY_NAME);
}

/* ---------- ESC/POS ---------- */

const ESC = 0x1b;
const GS = 0x1d;

class EscPos {
  private bytes: number[] = [];

  init(): this {
    this.bytes.push(ESC, 0x40);
    return this;
  }

  align(mode: 'left' | 'center' | 'right'): this {
    const value = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    this.bytes.push(ESC, 0x61, value);
    return this;
  }

  bold(on: boolean): this {
    this.bytes.push(ESC, 0x45, on ? 1 : 0);
    return this;
  }

  size(double: boolean): this {
    this.bytes.push(GS, 0x21, double ? 0x11 : 0x00);
    return this;
  }

  text(value: string): this {
    for (const char of value) {
      const code = char.codePointAt(0) ?? 63;
      this.bytes.push(code < 256 ? code : 63);
    }
    return this;
  }

  line(value = ''): this {
    this.text(value);
    this.bytes.push(0x0a);
    return this;
  }

  separator(): this {
    return this.line('--------------------------------');
  }

  feed(lines = 1): this {
    for (let index = 0; index < lines; index += 1) {
      this.bytes.push(0x0a);
    }
    return this;
  }

  cut(): this {
    this.bytes.push(GS, 0x56, 0x00);
    return this;
  }

  toBase64(): string {
    return base64FromBytes(this.bytes);
  }
}

function base64FromBytes(bytes: number[]): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index];
    const b1 = bytes[index + 1];
    const b2 = bytes[index + 2];
    result += alphabet[b0 >> 2];
    result += alphabet[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    result += b1 === undefined ? '=' : alphabet[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    result += b2 === undefined ? '=' : alphabet[b2 & 63];
  }
  return result;
}

export interface TicketLine {
  name: string;
  quantity: number;
  totalLabel: string;
}

export interface TicketPayload {
  business: string;
  number: number;
  date: string;
  items: TicketLine[];
  subtotal: string;
  tax: string;
  total: string;
  footer?: string | null;
  customer?: string | null;
}

/** Arma el ticket en ESC/POS, 58 mm (32 columnas). */
export function buildTicket(payload: TicketPayload): string {
  const order = new EscPos().init().align('center');
  order.size(true).bold(true).line(payload.business).bold(false).size(false);
  order.line(`Ticket #${payload.number}`);
  order.line(payload.date);
  if (payload.customer) {
    order.line(`Cliente: ${payload.customer}`);
  }
  order.align('left').separator();

  for (const item of payload.items) {
    const quantity = Number.isInteger(item.quantity)
      ? String(item.quantity)
      : item.quantity.toFixed(2);
    order.line(`${quantity} x ${item.name}`);
    order.align('right').line(item.totalLabel).align('left');
  }

  order.separator();
  order.line(`Subtotal: ${payload.subtotal}`);
  order.line(`IVA: ${payload.tax}`);
  order.bold(true).size(true).line(`TOTAL: ${payload.total}`).size(false).bold(false);
  if (payload.footer) {
    order.align('center').feed(1).line(payload.footer);
  }
  order.feed(3).cut();
  return order.toBase64();
}

export async function printEscPos(base64: string): Promise<void> {
  if (!native) {
    throw new Error('La impresión no está disponible en este dispositivo.');
  }
  await native.print(base64);
}

/** Imprime una línea de prueba para verificar la conexión. */
export async function printTest(business: string): Promise<void> {
  const order = new EscPos()
    .init()
    .align('center')
    .size(true)
    .bold(true)
    .line(business)
    .size(false)
    .bold(false)
    .line('Prueba de impresión')
    .separator()
    .line('Si lees esto, la impresora')
    .line('está configurada correctamente.')
    .feed(3)
    .cut();
  await printEscPos(order.toBase64());
}
