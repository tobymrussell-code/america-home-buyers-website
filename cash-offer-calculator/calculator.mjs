export function compareProceeds({ value, payoff, repairs, commission, listingClosing, holding, buyerConcession, asIsClosing }) {
  const agentCosts = Math.round(value * commission / 100);
  const concessionCost = Math.round(value * buyerConcession / 100);
  const asIsPrice = Math.round(value * 0.75);
  const listingNet = value - agentCosts - concessionCost - repairs - listingClosing - holding - payoff;
  const asIsNet = asIsPrice - asIsClosing - payoff;
  return { agentCosts, concessionCost, asIsPrice, listingNet, asIsNet, difference: listingNet - asIsNet };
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

  form.addEventListener('invalid', event => {
    const group = event.target.closest('details');
    if (group) group.open = true;
  }, true);

  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = Array.from(form.querySelectorAll('input'));
    const inputs = Object.fromEntries(fields.map(field => [field.id, Number(field.value)]));
    const includesPayoff = form.querySelector('#payoff').value !== '';
    const { agentCosts, concessionCost, asIsPrice, listingNet, asIsNet, difference } = compareProceeds(inputs);
    const zero = '—';
    const cost = amount => amount ? dollars.format(-amount) : zero;
    const rows = [
      ['Sale price', dollars.format(inputs.value), dollars.format(asIsPrice)],
      ['Updates and repairs', cost(inputs.repairs), zero],
      ['Listing fee', cost(agentCosts), zero],
      ['Help with the buyer’s costs', cost(concessionCost), zero],
      ['Listing closing costs', cost(inputs.listingClosing), zero],
      ['Bills while you wait', cost(inputs.holding), zero],
      ['As-is sale costs', zero, cost(inputs.asIsClosing)],
    ];
    if (includesPayoff) rows.push(['Mortgage payoff', cost(inputs.payoff), cost(inputs.payoff)]);
    rows.push([includesPayoff ? 'After payoff' : 'Before payoff', dollars.format(listingNet), dollars.format(asIsNet)]);

    breakdown.replaceChildren();
    for (const [label, listing, asIs] of rows) {
      const row = breakdown.insertRow();
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      row.insertCell().textContent = listing;
      row.insertCell().textContent = asIs;
    }

    status.textContent = difference === 0
      ? 'Both scenarios have the same estimated proceeds.'
      : `${difference > 0 ? 'Listing' : 'The as-is sale'} shows ${dollars.format(Math.abs(difference))} more in estimated proceeds.`;
    if (listingNet < 0 || asIsNet < 0) {
      status.textContent += ' A negative amount means you may need to bring money to closing.';
    }
    document.querySelector('#listing-total').textContent = dollars.format(listingNet);
    document.querySelector('#as-is-total').textContent = dollars.format(asIsNet);
    document.querySelector('#payoff-context').textContent = includesPayoff
      ? 'After paying off your mortgage.'
      : 'Before paying off your mortgage.';
    results.hidden = false;
    comparison.focus();
  });
}
