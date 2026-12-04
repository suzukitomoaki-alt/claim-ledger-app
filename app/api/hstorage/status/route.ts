import { NextResponse } from 'next/server';
import { isHStorageConfigured } from '@/lib/hstorage-integration';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    configured: isHStorageConfigured({
      HSTORAGE_API_KEY: process.env.HSTORAGE_API_KEY,
      HSTORAGE_SECRET_KEY: process.env.HSTORAGE_SECRET_KEY,
      HSTORAGE_EMAIL: process.env.HSTORAGE_EMAIL,
    }),
  });
}
