'use client';
/**
 * Calculadora de precio objetivo (RF15, spec 9.4) sobre calculateTargetPrice del dominio (aritmética exacta).
 * No consulta el servidor ni guarda nada.
 */
import { useId, useState, type FormEvent } from 'react';
import { UNITS, UNIT_CODES, calculateTargetPrice, formatCLP, formatQuantity, unitLabel, type PricingMode, type PricingResult } from '@hortinexo/domain';
import { Choice, Field, Fieldset, SelectInput, TextInput } from '@/components/form';
import { Alert, Button, Card, SectionTitle } from '@/components/ui';

export function PriceCalculator() {
  const uid = useId();
  const [costs, setCosts] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('kg');
  const [loss, setLoss] = useState('');
  const [mode, setMode] = useState<PricingMode | null>(null);
  const [rate, setRate] = useState('');
  const [result, setResult] = useState<PricingResult | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setResult(calculateTargetPrice({ totalCostsClp: costs, estimatedQuantity: quantity, lossPercent: loss, mode, ratePercent: rate, unit }));
  }

  const err = result && !result.ok ? result : null;
  const fieldError = (f: string) => (err && err.field === f ? err.message : undefined);
  const uName = UNITS[unit as keyof typeof UNITS]?.name ?? unit;

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Card>
        <SectionTitle>Datos</SectionTitle>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <Field
            id={`${uid}-c`}
            label="Costos totales asignados ($)"
            hint="Semillas, insumos, mano de obra, energía, arriendo, transporte, envases, comisiones… Ej.: 300.000 o 300 mil."
            error={fieldError('totalCostsClp')}
          >
            <TextInput id={`${uid}-c`} inputMode="decimal" value={costs} onChange={(e) => setCosts(e.target.value)} hint error={fieldError('totalCostsClp')} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id={`${uid}-q`} label="Cantidad cosechada estimada" hint="Coma para decimales (12,5). «1.200» es ambiguo: escribe 1200." error={fieldError('estimatedQuantity')}>
              <TextInput id={`${uid}-q`} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} hint error={fieldError('estimatedQuantity')} />
            </Field>
            <Field id={`${uid}-u`} label="Unidad de venta">
              <SelectInput id={`${uid}-u`} value={unit} onChange={(e) => setUnit(e.target.value)}>
                {UNIT_CODES.map((u) => (
                  <option key={u} value={u}>
                    {UNITS[u].name}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>
          <Field id={`${uid}-l`} label="Merma esperada (%)" hint="Producto que no se podrá vender (descarte, pérdidas). Vacío = 0 %." error={fieldError('lossPercent')}>
            <TextInput id={`${uid}-l`} inputMode="decimal" value={loss} onChange={(e) => setLoss(e.target.value)} hint error={fieldError('lossPercent')} />
          </Field>
          <Fieldset id={`${uid}-m`} legend="Modalidad" error={fieldError('mode')}>
            <Choice
              name={`${uid}-mode`}
              label="Recargo sobre el costo"
              description="Sumas un porcentaje al costo. 20 % de recargo sobre $1.000 = $1.200."
              checked={mode === 'markup'}
              onChange={() => setMode('markup')}
            />
            <Choice
              name={`${uid}-mode`}
              label="Margen sobre el precio de venta"
              description="El porcentaje es parte del precio final. 20 % de margen sobre costo $1.000 = $1.250 (el 20 % de $1.250 son $250)."
              checked={mode === 'margin'}
              onChange={() => setMode('margin')}
            />
          </Fieldset>
          <Field id={`${uid}-r`} label={mode === 'margin' ? 'Margen (%)' : 'Recargo (%)'} error={fieldError('ratePercent')}>
            <TextInput id={`${uid}-r`} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} error={fieldError('ratePercent')} />
          </Field>
          <div>
            <Button type="submit">Calcular</Button>
          </div>
        </form>
      </Card>

      <div aria-live="polite" className="flex flex-col gap-4">
        {err ? (
          <Alert
            tone={err.code === 'INSUFFICIENT_INFORMATION' || err.code === 'MODE_REQUIRED' ? 'warning' : 'error'}
            title={
              err.code === 'INSUFFICIENT_INFORMATION'
                ? 'Información insuficiente'
                : err.code === 'AMBIGUOUS_NUMBER'
                  ? 'Número ambiguo'
                  : err.code === 'MODE_REQUIRED'
                    ? 'Falta elegir la modalidad'
                    : 'Revisa los datos'
            }
          >
            {err.message}
          </Alert>
        ) : null}
        {result && result.ok ? (
          <Card>
            <SectionTitle>Resultado</SectionTitle>
            <p className="text-ink-muted">Precio objetivo por {uName}</p>
            <p className="text-4xl font-bold tabular-nums text-ink">{formatCLP(result.targetPrice)}</p>
            <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-ink-muted">Cantidad vendible</dt>
                <dd className="font-semibold">
                  {formatQuantity(result.sellableQuantity)} {unitLabel(unit, result.sellableQuantity)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-ink-muted">Costo por {uName}</dt>
                <dd className="font-semibold">{formatCLP(result.costPerUnitClp)}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-sm text-ink-muted">Fórmula</dt>
                <dd className="font-mono text-sm">{result.formula}</dd>
              </div>
            </dl>
            <ul className="mt-4 flex flex-col gap-2">
              {result.warnings.map((w) => (
                <li key={w}>
                  <Alert tone="warning" title={w} />
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        <Alert tone="info" title="No es un precio de mercado">
          Es el precio que cubriría tus costos con el recargo o margen que elijas. Compáralo con tus referencias (por ejemplo, ODEPA) y con lo
          que pagan tus clientes antes de decidir.
        </Alert>
      </div>
    </div>
  );
}
