import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { retryClientResource } from '../../utils/clientDataRuntime';

type Result = { id: string; label: string; detail: string; to: string };

function has(query: string, values: Array<string | number | undefined>) {
  return values.some((value) => String(value ?? '').toLocaleLowerCase().includes(query));
}

export default function ClientSearchResults() {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').trim();
  const [input, setInput] = useState(query);
  const normalized = query.toLocaleLowerCase();
  const { requests, offers, orders, conversations, clientNotifications, clientDataLoadState, clientDataLoadErrors } = useStore();

  const groups = useMemo(() => {
    if (!normalized) return [];
    return [
      {
        title: 'Requests',
        rows: requests.filter((item) => has(normalized, [item.id, item.partName, item.category, item.vehicle.brand, item.vehicle.model, item.location]))
          .map((item) => ({ id: item.id, label: item.partName, detail: `Request ${item.id} · ${item.status.replaceAll('_', ' ')}`, to: `/client/requests/${encodeURIComponent(item.id)}` })),
      },
      {
        title: 'Offers',
        rows: offers.filter((item) => has(normalized, [item.id, item.partName, item.partBrand, item.sellerShop, item.sellerName]))
          .map((item) => ({ id: item.id, label: item.partName, detail: `${item.sellerShop} · ${item.status}`, to: `/client/offers/${encodeURIComponent(item.id)}` })),
      },
      {
        title: 'Orders',
        rows: orders.filter((item) => has(normalized, [item.id, item.partName, item.sellerShop, item.sellerName]))
          .map((item) => ({ id: item.id, label: item.partName, detail: `Order ${item.id} · ${item.status.replaceAll('_', ' ')}`, to: `/client/orders/${encodeURIComponent(item.id)}` })),
      },
      {
        title: 'Messages',
        rows: conversations.filter((item) => has(normalized, [item.contextLabel, item.lastMessage, ...item.messages.map((message) => message.content)]))
          .map((item) => ({ id: item.id, label: item.contextLabel, detail: item.lastMessage, to: `/client/messages?conversationId=${encodeURIComponent(item.id)}` })),
      },
      {
        title: 'Notifications',
        rows: clientNotifications.filter((item) => has(normalized, [item.title, item.message]))
          .map((item) => ({ id: item.id, label: item.title, detail: item.message, to: item.link?.startsWith('/client/') ? item.link : '/client/notifications' })),
      },
    ];
  }, [clientNotifications, conversations, normalized, offers, orders, requests]);

  const isLoading = Object.values(clientDataLoadState).some((status) => status === 'loading' || status === 'idle');
  const searchableResources = ['requests', 'offers', 'orders', 'notifications', 'conversations'] as const;
  const failedResources = searchableResources.filter((resource) => clientDataLoadState[resource] === 'error');
  const count = groups.reduce((total, group) => total + group.rows.length, 0);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = input.trim();
    if (value) setParams({ q: value });
  }

  return (
    <section className="tds-search-page space-y-6" aria-labelledby="search-title">
      <header className="space-y-2">
        <p className="tds-eyebrow">Your activity</p>
        <h1 id="search-title">Search Across Account</h1>
        <p className="text-sm text-text-secondary">Find requests, offers, orders, messages, and notifications in your account.</p>
      </header>

      <form className="tds-search-page__form flex gap-2" role="search" onSubmit={submit}>
        <label className="sr-only" htmlFor="client-results-search">Search your activity</label>
        <div className="relative min-w-0 flex-1">
          <Search size={18} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
          <input id="client-results-search" className="input-field pl-10" type="search" autoFocus value={input} onChange={(event) => setInput(event.target.value)} placeholder="Try a part name, request number, or seller" />
        </div>
        <button type="submit" className="btn-primary">Search</button>
      </form>

      {!query ? (
        <div className="card p-6 text-sm text-text-secondary">Enter a search term to see matching account activity.</div>
      ) : isLoading ? (
        <div className="grid gap-3" aria-label="Loading search results" aria-busy="true">
          <div className="h-20 animate-pulse rounded-xl bg-white" />
          <div className="h-20 animate-pulse rounded-xl bg-white" />
        </div>
      ) : <>
      {failedResources.length > 0 && <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900" role="alert">
        <p>Some account activity could not be searched. {failedResources.map((resource) => clientDataLoadErrors[resource]).filter(Boolean).join(' ')}</p>
        <button type="button" className="mt-2 font-semibold underline" onClick={() => { void Promise.all(failedResources.map((resource) => retryClientResource(resource))); }}>Retry failed sections</button>
      </div>}
      {count ? (
        <div className="space-y-5">
          <p className="text-sm text-text-secondary">{count} {count === 1 ? 'match' : 'matches'} for <strong className="text-text-primary">“{query}”</strong></p>
          {groups.filter((group) => group.rows.length > 0).map((group) => (
            <section key={group.title} className="space-y-2" aria-labelledby={`search-${group.title.toLowerCase()}`}>
              <h2 id={`search-${group.title.toLowerCase()}`} className="tds-search-page__group-title">{group.title} <span>{group.rows.length}</span></h2>
              <div className="card divide-y divide-border overflow-hidden">
                {group.rows.map((row: Result) => (
                  <Link key={row.id} to={row.to} className="tds-search-result flex items-center justify-between gap-4 px-4 py-4">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-text-primary">{row.label}</span>
                      <span className="mt-1 block truncate text-xs text-text-secondary">{row.detail}</span>
                    </span>
                    <span aria-hidden="true" className="tds-search-result__arrow">Open</span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="card p-8 text-center">
          <h2 className="text-base font-semibold">No matches found</h2>
          <p className="mt-2 text-sm text-text-secondary">Try another term. Search covers your requests, offers, orders, messages, and notifications.</p>
        </div>
      )}
      </>}
    </section>
  );
}
