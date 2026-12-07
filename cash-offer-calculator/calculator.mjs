export function compareProceeds({ value, payoff, repairs, commission, listingClosing, holding, cashPercent, cashClosing }) {
  const agentCosts = Math.round(value * commission / 100);
  const cashPrice = Math.round(value * cashPercent / 100);
  const listingNet = value - agentCosts - repairs - listingClosing - holding - payoff;
  const cashNet = cashPrice - cashClosing - payoff;
  return { agentCosts, cashPrice, listingNet, cashNet, difference: listingNet - cashNet };
}

if (typeof document !== 'undefined') {
  const form = document.querySelector('#seller-estimate');
  const comparison = document.querySelector('#comparison');
  const results = document.querySelector('#estimate-results');
  const status = document.querySelector('#estimate-status');
  const breakdown = results.querySelector('tbody');
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  form.addEventListener('input', () => {
    if (results.hidden) return;
    results.hidden = true;
    status.textContent = 'Your inputs changed. Select Compare My Take-Home to update.';
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = Array.from(form.querySelectorAll('input'));
    const inputs = Object.fromEntries(fields.map(field => [field.id, Number(field.value)]));
    const includesPayoff = form.querySelector('#payoff').value !== '';
    const { agentCosts, cashPrice, listingNet, cashNet, difference } = compareProceeds(inputs);
    const zero = '—';
    const cost = amount => amount ? dollars.format(-amount) : zero;
    const rows = [
      ['Sale price', dollars.format(inputs.value), dollars.format(cashPrice)],
      ['Repairs and prep', cost(inputs.repairs), zero],
      ['Agent commissions', cost(agentCosts), zero],
      ['Listing closing costs', cost(inputs.listingClosing), zero],
      ['Listing holding costs', cost(inputs.holding), zero],
      ['Cash sale costs', zero, cost(inputs.cashClosing)],
    ];
    if (includesPayoff) rows.push(['Mortgage payoff', cost(inputs.payoff), cost(inputs.payoff)]);
    rows.push([includesPayoff ? 'After payoff' : 'Before payoff', dollars.format(listingNet), dollars.format(cashNet)]);

    breakdown.replaceChildren();
    for (const [label, listing, cash] of rows) {
      const row = breakdown.insertRow();
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      row.insertCell().textContent = listing;
      row.insertCell().textContent = cash;
    }

    status.textContent = difference === 0
      ? 'Both scenarios have the same estimated proceeds.'
      : `${difference > 0 ? 'Listing' : 'The cash sale'} shows ${dollars.format(Math.abs(difference))} more in estimated proceeds.`;
    if (listingNet < 0 || cashNet < 0) {
      status.textContent += ' A negative amount means you may need to bring money to closing.';
    }
    results.hidden = false;
    comparison.focus();
  });
}
