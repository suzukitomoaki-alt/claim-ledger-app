import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const defaultFolderId = (
    process.env.VITE_GOOGLE_DRIVE_FOLDER_ID ||
    process.env.VITE_DRIVE_FOLDER_ID ||
    process.env.NEXT_PUBLIC_GOOGLE_DRIVE_FOLDER_ID ||
    process.env.NEXT_PUBLIC_DRIVE_FOLDER_ID ||
    ''
  ).trim();

  return NextResponse.json({
    configured: true,
    hasDefaultFolderId: Boolean(defaultFolderId),
  });
}
