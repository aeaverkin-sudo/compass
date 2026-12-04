import { NextResponse } from "next/server";
import {
  passTokenMatches,
  registerPassDevice,
  serialFromWalletPath,
  unregisterPassDevice,
  walletDeviceMark,
} from "@/shared/services/wallet-registration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteProps = { params: Promise<{ deviceLibraryIdentifier: string; passTypeIdentifier: string; serialNumber: string }> };

const DEVICE = /^[A-Za-z0-9_-]{8,128}$/;

function noStore(status: number) {
  return new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });
}

function appleToken(request: Request): string {
  const match = /^ApplePass\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  return match?.[1] ?? "";
}

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

type PassCheck = { device: string; serial: string } | { refused: string };

async function checkPass(request: Request, context: RouteProps): Promise<PassCheck> {
  const { deviceLibraryIdentifier, passTypeIdentifier, serialNumber } = await context.params;
  const device = decoded(deviceLibraryIdentifier);
  const passType = decoded(passTypeIdentifier);
  const serial = serialFromWalletPath(new URL(request.url).pathname) ?? decoded(serialNumber);
  if (!DEVICE.test(device)) return { refused: "device" };
  if (!process.env.APPLE_PASS_TYPE_ID || passType !== process.env.APPLE_PASS_TYPE_ID) return { refused: "pass type" };
  if (!appleToken(request)) return { refused: "no token" };
  if (!passTokenMatches(serial, appleToken(request))) return { refused: "token" };
  return { device, serial };
}

/** One line per register or unregister. The device shows only as its mark, the account not at all. */
function logPass(action: "register" | "unregister", status: number, why: string, pass?: { device: string; serial: string }) {
  const slot = pass ? (/-(\d+)$/.exec(pass.serial.slice("person-".length + 36))?.[1] ?? "1") : "?";
  const device = pass ? walletDeviceMark(pass.device) : "?";
  console.info(`[wallet] ${action} ${status} ${why} slot ${slot} device ${device}`);
}

/** Wallet calls this once the pass is on the device. Success only after the row and the account are written. */
export async function POST(request: Request, context: RouteProps) {
  const pass = await checkPass(request, context);
  if ("refused" in pass) {
    logPass("register", 401, pass.refused);
    return noStore(401);
  }
  const body = (await request.json().catch(() => null)) as { pushToken?: unknown } | null;
  const pushToken = typeof body?.pushToken === "string" ? body.pushToken.trim() : "";
  if (pushToken.length < 16 || pushToken.length > 512 || /\s/.test(pushToken)) {
    logPass("register", 400, "push token", pass);
    return noStore(400);
  }
  try {
    const saved = await registerPassDevice(pass.serial, pass.device, pushToken);
    const status = !saved ? 401 : saved === "created" ? 201 : 200;
    logPass("register", status, saved ?? "no account", pass);
    return noStore(status);
  } catch (error) {
    console.error("[wallet] register", error instanceof Error ? error.message : error);
    logPass("register", 500, "db error", pass);
    return noStore(500);
  }
}

/** Wallet calls this when the pass is deleted. 200 once the registration is gone, including when it already was. */
export async function DELETE(request: Request, context: RouteProps) {
  const pass = await checkPass(request, context);
  if ("refused" in pass) {
    logPass("unregister", 401, pass.refused);
    return noStore(401);
  }
  try {
    const gone = await unregisterPassDevice(pass.serial, pass.device);
    if (!gone) {
      logPass("unregister", 401, "serial", pass);
      return noStore(401);
    }
    logPass("unregister", 200, `row ${gone.row}${gone.account ? "" : ", no account"}`, pass);
    return noStore(200);
  } catch (error) {
    console.error("[wallet] unregister", error instanceof Error ? error.message : error);
    logPass("unregister", 500, "db error", pass);
    return noStore(500);
  }
}
