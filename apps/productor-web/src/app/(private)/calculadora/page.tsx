import type { Metadata } from 'next';
import { requireProducer } from '@/lib/session';
import { PageHeader } from '@/components/ui';
import { PriceCalculator } from './calculator';

export const metadata: Metadata = { title: 'Calculadora de precio' };

export default async function CalculatorPage() {
  await requireProducer();
  return (
    <>
      <PageHeader
        title="Calculadora de precio objetivo"
        description="Calcula el precio por unidad que cubre tus costos, considerando la merma y un recargo o margen. El cálculo se hace en tu navegador con aritmética exacta; no se guarda."
      />
      <PriceCalculator />
    </>
  );
}
