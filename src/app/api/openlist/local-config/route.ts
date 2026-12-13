import { NextResponse } from 'next/server';
export const dynamic='force-dynamic';
export function GET(){return NextResponse.json({error:'本地 AList 已停用'},{status:410});}
export const POST=GET;
