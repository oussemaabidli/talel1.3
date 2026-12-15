import React, { useState } from 'react';
import { useStore } from '../../store/useStore';
import { SearchInput } from '../../components/ui';
import { formatCurrency, formatDate } from '../../utils/helpers';
import { loadHostTransactions } from '../../api/host';

export const HostTransactions: React.FC = () => {
  const { transactions, transactionPagination, transactionTotals } = useStore();
  const [search, setSearch] = useState('');
  const filteredTransactions = transactions.filter((transaction) => {
    if (!search) return true;
    const query = search.toLowerCase();
    return transaction.id.toLowerCase().includes(query)
      || transaction.orderId.toLowerCase().includes(query)
      || transaction.clientName.toLowerCase().includes(query)
      || transaction.sellerName.toLowerCase().includes(query);
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div className="tds-page-banner">
        <h1 className="text-2xl font-extrabold text-navy-900">Marketplace Order Values</h1>
        <p className="text-sm text-text-secondary">Recorded order values only. Payments, fees, and settlements are not connected.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="stat-card">
          <span className="text-xs font-semibold text-text-secondary uppercase">Recorded Order Value</span>
          <p className="mt-2 text-2xl font-extrabold text-navy-900">{formatCurrency(Number(transactionTotals.grossOrderValueTnd))}</p>
          <span className="text-xs text-text-secondary">Across {transactionTotals.orderCount} orders</span>
        </div>
        <div className="stat-card bg-green-50/50 border-green-200">
          <span className="text-xs font-semibold text-green-800 uppercase">Payment Ledger</span>
          <p className="mt-2 text-2xl font-extrabold text-green-900">Not connected</p>
          <span className="text-xs font-bold text-primary">No payment or payout records</span>
        </div>
      </div>

      <div className="card p-4">
        <h2 className="mb-2 text-sm font-bold text-navy-900">Search Orders</h2>
        <div className="max-w-md">
          <SearchInput value={search} onChange={setSearch} placeholder="Search order ID, buyer, or seller..." />
        </div>
      </div>

      <div className="card overflow-hidden">
        <header className="flex items-end justify-between gap-4 border-b border-border p-5">
          <div>
            <h2 className="text-base font-bold text-navy-900">Order Value Records</h2>
            <p className="mt-1 text-xs text-text-secondary">Payment and payout records are unavailable.</p>
          </div>
          <span className="font-mono text-xs text-text-secondary">{transactionPagination.total} ORDERS</span>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-secondary uppercase bg-surface-secondary/50">
                <th className="py-3 px-4">Order ID</th>
                <th className="py-3 px-4">Buyer</th>
                <th className="py-3 px-4">Seller</th>
                <th className="py-3 px-4">Recorded Value</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4">Payout</th>
                <th className="py-3 px-4">Placed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredTransactions.map((transaction) => (
                <tr key={transaction.id} className="hover:bg-surface-secondary/40">
                  <td className="py-3.5 px-4 font-bold text-xs text-navy-900 font-mono">#{transaction.orderId}</td>
                  <td className="py-3.5 px-4 text-xs font-semibold text-navy-900">{transaction.clientName}</td>
                  <td className="py-3.5 px-4 text-xs font-semibold text-navy-900">{transaction.sellerName}</td>
                  <td className="py-3.5 px-4 text-xs font-bold text-navy-900">{formatCurrency(transaction.amount)}</td>
                  <td className="py-3.5 px-4 text-xs font-bold text-green-700">Not connected</td>
                  <td className="py-3.5 px-4 text-xs font-bold text-text-secondary">Not connected</td>
                  <td className="py-3.5 px-4 text-xs text-text-secondary">{formatDate(transaction.createdAt)}</td>
                </tr>
              ))}
              {filteredTransactions.length === 0 && (
                <tr><td colSpan={7} className="p-8 text-center text-sm text-text-secondary">No orders match this search.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-text-secondary">
          <span>Page {transactionPagination.page} of {Math.max(1, Math.ceil(transactionPagination.total / transactionPagination.limit))} · {transactionPagination.total} orders</span>
          <div className="flex gap-2">
            <button className="btn-secondary px-3 py-1.5" disabled={transactionPagination.page <= 1} onClick={() => void loadHostTransactions(transactionPagination.page - 1)}>Previous</button>
            <button className="btn-secondary px-3 py-1.5" disabled={transactionPagination.page * transactionPagination.limit >= transactionPagination.total} onClick={() => void loadHostTransactions(transactionPagination.page + 1)}>Next</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HostTransactions;
