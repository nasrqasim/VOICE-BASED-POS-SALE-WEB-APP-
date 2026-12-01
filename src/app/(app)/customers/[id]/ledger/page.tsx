'use client';
import { useParams } from 'next/navigation';
import { PartyLedgerView } from '@/components/ledger/PartyLedgerView';

export default function CustomerLedgerPage() {
  const { id } = useParams<{ id: string }>();
  return <PartyLedgerView partyType="customer" partyId={id} />;
}
