import { useMemo } from 'react';
import QRCode from 'qrcode';
import { paiseToRupeeInput } from '../money';

export interface UpiPaymentDetails {
  upiId: string;
  name: string;
  amountPaise: number;
}

/**
 * Builds the standard UPI payment text that goes inside the QR code, like
 * upi://pay?pa=name@bank&pn=Name&am=1250.00&cu=INR. The app never opens this
 * link itself; a UPI app reads it when the user scans the QR code.
 */
export function buildUpiUri({ upiId, name, amountPaise }: UpiPaymentDetails): string {
  const pairs: [string, string][] = [
    ['pa', upiId],
    ['pn', name],
    ['am', paiseToRupeeInput(amountPaise)],
    ['cu', 'INR'],
  ];
  const query = pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `upi://pay?${query}`;
}

interface QrCodeProps {
  value: string;
  label: string;
}

/**
 * Draws a QR code as SVG inside the app. No image service or network request
 * is used. The code is always dark on white so phone cameras can read it in
 * light mode and dark mode.
 */
export function QrCode({ value, label }: QrCodeProps) {
  const { path, viewSize } = useMemo(() => {
    const created = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = created.modules.size;
    // Four quiet modules on every side, as QR scanners expect.
    const margin = 4;
    const parts: string[] = [];
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (created.modules.get(row, column)) {
          parts.push(`M${column + margin} ${row + margin}h1v1h-1z`);
        }
      }
    }
    return { path: parts.join(''), viewSize: count + margin * 2 };
  }, [value]);

  return (
    <svg
      className="qr-svg"
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      width="100%"
      height="100%"
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={viewSize} height={viewSize} fill="#ffffff" />
      <path d={path} fill="#061f17" />
    </svg>
  );
}
