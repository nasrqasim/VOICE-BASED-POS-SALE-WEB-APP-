import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { parseVoiceCommand, type VoiceEntityCandidate } from '@/lib/voice/parser';
import { getCustomerBalancePaisa } from '@/lib/services/party.service';

const parseSchema = z.object({
  text: z.string().min(1),
});

export async function POST(req: NextRequest) {
  return withAuth('sales.create', async () => {
    const body = parseSchema.parse(await req.json());
    const db = getDb();

    const customers = db
      .prepare(`SELECT id, name, phone, COALESCE(synonyms, '') as synonyms FROM customers WHERE status = 'active'`)
      .all() as VoiceEntityCandidate[];

    const vendors = db
      .prepare(`SELECT id, name, phone, COALESCE(synonyms, '') as synonyms FROM vendors WHERE status = 'active'`)
      .all() as VoiceEntityCandidate[];

    const items = db
      .prepare(
        `SELECT id, name, COALESCE(synonyms, '') as synonyms, unit_name as unitName, sale_price_paisa as salePricePaisa,
                purchase_price_paisa as purchasePricePaisa, current_stock_milli as currentStockMilli
         FROM items WHERE status = 'active'`
      )
      .all() as VoiceEntityCandidate[];

    const parsed = parseVoiceCommand(body.text, { customers, vendors, items });

    let customerBalancePaisa: number | null = null;
    if (parsed.customerMatch) {
      customerBalancePaisa = getCustomerBalancePaisa(db, parsed.customerMatch.id);
    }

    return NextResponse.json({ parsed, customerBalancePaisa });
  });
}
