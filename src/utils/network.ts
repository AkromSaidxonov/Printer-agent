import os from 'os';

interface NetworkDetails {
  localIp: string;
  macAddress: string;
}

/**
 * Returns the first non-internal IPv4 address and its associated MAC address.
 * Falls back to '127.0.0.1' / '00:00:00:00:00:00' if no external interface
 * is available (e.g., no network cable on first boot).
 */
export function getNetworkDetails(): NetworkDetails {
  const interfaces = os.networkInterfaces();

  for (const iface of Object.values(interfaces)) {
    if (!iface) continue;

    for (const detail of iface) {
      if (detail.family === 'IPv4' && !detail.internal && detail.address !== '127.0.0.1') {
        return {
          localIp: detail.address,
          macAddress: detail.mac ?? '00:00:00:00:00:00',
        };
      }
    }
  }

  return { localIp: '127.0.0.1', macAddress: '00:00:00:00:00:00' };
}

/**
 * Returns true if the agent can likely reach the outside world.
 * Simple heuristic: at least one non-loopback IPv4 interface is up.
 */
export function hasNetworkConnectivity(): boolean {
  const { localIp } = getNetworkDetails();
  return localIp !== '127.0.0.1';
}
