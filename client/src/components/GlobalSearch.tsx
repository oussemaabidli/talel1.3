import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useStore } from '../store/useStore';

type SearchItem = { kind: string; title: string; detail: string; to: string; id: string };

function matches(query: string, values: Array<string | undefined>) {
  return values.some((value) => value?.toLocaleLowerCase().includes(query));
}

export function GlobalSearch() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const { requests, offers, orders, conversations, clientNotifications } = useStore();
  const normalized = value.trim().toLocaleLowerCase();

  const suggestions = useMemo<SearchItem[]>(() => {
    if (normalized.length < 2) return [];
    const results: SearchItem[] = [];
    requests.filter((item) => matches(normalized, [item.id, item.partName, item.category, item.vehicle.brand, item.vehicle.model]))
      .slice(0, 3).forEach((item) => results.push({ kind: 'Request', title: item.partName, detail: `Request ${item.id}`, to: `/client/requests/${encodeURIComponent(item.id)}`, id: item.id }));
    offers.filter((item) => matches(normalized, [item.id, item.partName, item.partBrand, item.sellerShop, item.sellerName]))
      .slice(0, 2).forEach((item) => results.push({ kind: 'Offer', title: item.partName, detail: item.sellerShop, to: `/client/offers/${encodeURIComponent(item.id)}`, id: item.id }));
    orders.filter((item) => matches(normalized, [item.id, item.partName, item.sellerShop, item.sellerName]))
      .slice(0, 2).forEach((item) => results.push({ kind: 'Order', title: item.partName, detail: `Order ${item.id}`, to: `/client/orders/${encodeURIComponent(item.id)}`, id: item.id }));
    conversations.filter((item) => matches(normalized, [item.contextLabel, item.lastMessage, ...item.messages.map((message) => message.content)]))
      .slice(0, 2).forEach((item) => results.push({ kind: 'Message', title: item.contextLabel, detail: item.lastMessage, to: `/client/messages?conversationId=${encodeURIComponent(item.id)}`, id: item.id }));
    clientNotifications.filter((item) => matches(normalized, [item.title, item.message]))
      .slice(0, 2).forEach((item) => results.push({ kind: 'Notification', title: item.title, detail: item.message, to: '/client/notifications', id: item.id }));
    return results.slice(0, 7);
  }, [clientNotifications, conversations, normalized, offers, orders, requests]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = value.trim();
    if (!query) return;
    setOpen(false);
    navigate(`/client/search?q=${encodeURIComponent(query)}`);
  }

  return (
    <form className="tds-global-search relative w-full" role="search" onSubmit={submit}>
      <label className="sr-only" htmlFor="client-global-search">Search requests, offers, orders, messages, and notifications</label>
      <Search size={17} aria-hidden="true" className="tds-global-search__icon absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
      <input
        id="client-global-search"
        type="search"
        placeholder="Search your Talel activity"
        autoComplete="off"
        value={value}
        onChange={(event) => { setValue(event.target.value); setActiveIndex(-1); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { setOpen(false); return; }
          if (!suggestions.length) return;
          if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActiveIndex((index) => index < 0 ? 0 : (index + 1) % suggestions.length); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActiveIndex((index) => index < 0 ? suggestions.length - 1 : (index - 1 + suggestions.length) % suggestions.length); }
          if (event.key === 'Enter' && open && activeIndex >= 0 && suggestions[activeIndex]) { event.preventDefault(); navigate(suggestions[activeIndex].to); setOpen(false); }
        }}
        className="input-field pl-10"
        aria-autocomplete="list"
        aria-controls="client-search-suggestions"
        aria-activedescendant={open && activeIndex >= 0 && suggestions[activeIndex] ? `client-search-option-${activeIndex}` : undefined}
        aria-expanded={open && suggestions.length > 0}
      />
      {open && normalized.length >= 2 && (
        <div id="client-search-suggestions" className="tds-search-suggestions absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-border bg-white shadow-lg" role="listbox" aria-label="Search suggestions">
          {suggestions.length ? suggestions.map((item, index) => (
            <Link
              key={`${item.kind}-${item.id}`}
              to={item.to}
              id={`client-search-option-${index}`}
              role="option"
              aria-selected={activeIndex === index}
              tabIndex={-1}
              className="tds-search-suggestion flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0"
              onMouseMove={() => setActiveIndex(index)}
              onClick={() => setOpen(false)}
            >
              <span className="tds-search-suggestion__kind">{item.kind}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{item.title}</span>
                <span className="block truncate text-xs text-text-secondary">{item.detail}</span>
              </span>
            </Link>
          )) : <p className="px-4 py-3 text-sm text-text-secondary">No matches in your Talel activity yet.</p>}
          <button type="submit" className="tds-search-all w-full px-4 py-3 text-left text-sm font-semibold">View all results for “{value.trim()}”</button>
        </div>
      )}
    </form>
  );
}
