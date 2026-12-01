'use client';
import { useParams } from 'next/navigation';
import { PartyLedgerView } from '@/components/ledger/PartyLedgerView';

export default function VendorDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <PartyLedgerView partyType="vendor" partyId={id} />;
}
