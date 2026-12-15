import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { clientApiRoutes } from '../../api/client';
import { Avatar } from '../../components/ui';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/helpers';
import { isClientResourcePending } from '../../utils/clientDataLoading';
import { getClientResourceRevision, isClientResourceRevisionCurrent, markClientResourceChanged, retryClientResource } from '../../utils/clientDataRuntime';
import { mergeMessages } from '../../utils/messageMerge';
import { ChevronLeft, Package, ShieldCheck, MapPin, Send, MessageSquare, AlertCircle, Download } from 'lucide-react';

export const ClientOrderDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { orders, conversations, currentClient, clientSessionGeneration, clientDataLoadState, clientDataLoadErrors, updateOrder, addToast } = useStore();

  const [messageInput, setMessageInput] = useState('');

  const order = orders.find((o) => o.id === id);

  useEffect(() => {
    if (!id) return;
    let current = true;
    const sessionId = currentClient.id;
    const sessionGeneration = clientSessionGeneration;
    const revision = getClientResourceRevision('orders');
    clientApiRoutes.order(id).then((raw: any) => {
      const session = useStore.getState();
      if (!current || session.currentClient.id !== sessionId || session.clientSessionGeneration !== sessionGeneration || !isClientResourceRevisionCurrent('orders', revision)) return;
      updateOrder(id, {
        totalAmount: Number(raw.total ?? raw.totalAmount),
      });
    }).catch((error) => {
      if (current) addToast('error', error instanceof Error ? error.message : 'Could not load the latest order details.');
    });
    return () => { current = false; };
  }, [id, updateOrder, addToast, currentClient.id, clientSessionGeneration]);

  // Contextual conversation for this order
  const conversation = conversations.find(
    (c) => c.contextType === 'order' && c.contextId === id
  );

  useEffect(() => {
    if (!conversation) return;
    let current = true;
    clientApiRoutes.messages(conversation.id).then((rawMessages) => {
      if (!current) return;
      const messages = rawMessages.map((message: any) => {
        const sender = conversation.participants.find((participant) => participant.id === message.senderId);
        return { id: message.id, contextType: 'order' as const, contextId: String(id), contextLabel: `Order #${id}`, senderId: message.senderId, senderName: sender?.name ?? 'Talel member', senderRole: sender?.role ?? 'seller', senderAvatar: '', content: message.body, timestamp: message.createdAt, isRead: true };
      });
      const session = useStore.getState();
      if (session.currentClient.id !== currentClient.id || session.clientSessionGeneration !== clientSessionGeneration) return;
      useStore.setState((state) => state.currentClient.id === currentClient.id && state.clientSessionGeneration === clientSessionGeneration ? ({ conversations: state.conversations.map((item) => item.id === conversation.id ? (() => { const merged = mergeMessages(item.messages, messages); return { ...item, messages: merged, lastMessage: merged.at(-1)?.content ?? '', lastMessageTime: merged.at(-1)?.timestamp ?? item.lastMessageTime }; })() : item) }) : {});
    }).catch((error) => { if (current) addToast('error', error instanceof Error ? error.message : 'Could not load order conversation.'); });
    return () => { current = false; };
  }, [conversation?.id, id, addToast, currentClient.id, clientSessionGeneration]);

  if (!order) {
    if (isClientResourcePending(clientDataLoadState.orders)) return <div role="status" className="card mx-auto my-12 max-w-lg p-12 text-center text-sm text-text-secondary">Loading order…</div>;
    if (clientDataLoadState.orders === 'error') return <div role="alert" className="card mx-auto my-12 max-w-lg p-8 text-center text-sm text-red-800">{clientDataLoadErrors.orders || 'Orders could not be loaded.'}<button onClick={() => void retryClientResource('orders')} className="ml-2 font-semibold underline">Retry orders</button></div>;
    return (
      <div className="card p-12 text-center max-w-lg mx-auto my-12">
        <AlertCircle size={36} className="text-danger mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">Order Not Found</h2>
        <p className="text-xs text-text-secondary mt-1">This order does not exist or was deleted.</p>
        <button onClick={() => navigate('/client/orders')} className="btn-secondary mt-4">
          Back to Orders
        </button>
      </div>
    );
  }

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageInput.trim() || !conversation) return;
    try {
      const saved = await clientApiRoutes.sendMessage(conversation.id, messageInput.trim());
      const session = useStore.getState();
      if (session.currentClient.id !== currentClient.id || session.clientSessionGeneration !== clientSessionGeneration) return;
      const sentMessage = { id: saved.id, contextType: 'order' as const, contextId: order.id, contextLabel: `Order #${order.id}`, senderId: currentClient.id, senderName: currentClient.name, senderRole: 'client' as const, senderAvatar: '', content: saved.body, timestamp: saved.createdAt, isRead: true };
      useStore.setState((state) => state.currentClient.id === currentClient.id && state.clientSessionGeneration === clientSessionGeneration ? ({ conversations: state.conversations.map((item) => item.id === conversation.id ? (() => { const merged = mergeMessages(item.messages, [sentMessage]); return { ...item, messages: merged, lastMessage: merged.at(-1)?.content ?? '', lastMessageTime: merged.at(-1)?.timestamp ?? item.lastMessageTime }; })() : item) }) : {});
      markClientResourceChanged('conversations');
      setMessageInput(''); addToast('success', 'Message sent to seller.');
    }
    catch (e) { addToast('error', e instanceof Error ? e.message : 'Message could not be sent.'); }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div>
        <button
          onClick={() => navigate('/client/orders')}
          className="text-xs font-semibold text-text-secondary hover:text-navy-900 flex items-center gap-1 mb-2 transition-colors"
        >
          <ChevronLeft size={16} /> Back to Orders
        </button>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div><h1 className="text-2xl font-extrabold text-navy-900">{order.partName}</h1><p className="mt-1 text-xs text-text-secondary">Order #{order.id} · Placed {formatDate(order.createdAt)}</p></div>
          <span className="text-xs text-text-secondary">Payment and invoices are not enabled.</span>
        </div>
      </div>

      {/* Order Info & Contextual Messages Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (7 cols): Order Details & Seller Info */}
        <div className="lg:col-span-7 space-y-6">
          {/* Part and Seller Card */}
          <div className="card p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-bold text-navy-900">Purchased Item</h3>
              <span className="text-xs text-text-tertiary">Req #{order.requestId}</span>
            </div>

            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-xl bg-surface-tertiary flex items-center justify-center text-2xl shrink-0">
                ⚙️
              </div>
              <div className="space-y-1">
                <p className="text-base font-bold text-navy-900">{order.partName}</p>
                <p className="text-xs text-text-secondary">
                  Brand: <span className="font-semibold text-navy-900">{order.partBrand}</span> • Ref: {order.referenceNumber || 'OEM Standard'}
                </p>
                <div className="flex gap-2 text-xs pt-1">
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-medium capitalize">
                    Condition: {order.condition}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-medium">
                    Quantity: {order.quantity}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-border flex items-center justify-between text-xs">
              <span className="text-text-secondary">Seller:</span>
              <span className="font-bold text-navy-900">{order.sellerShop}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">Delivery Destination:</span>
              <span className="font-semibold text-navy-900">{order.location} ({order.deliveryMethod})</span>
            </div>
          </div>

          {/* Pricing Summary */}
          <div className="card p-6 space-y-3">
            <h3 className="text-sm font-bold text-navy-900 pb-2 border-b border-border">
              Financial Summary
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-text-secondary">
                <span>Part Price ({formatCurrency(order.price)} × {order.quantity}):</span>
                <span className="font-semibold text-navy-900">{formatCurrency(order.price * order.quantity)}</span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>Shipping / Courier:</span>
                <span className="font-semibold text-navy-900">
                  {order.deliveryCost === 0 ? 'Free' : formatCurrency(order.deliveryCost)}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>Platform payment protection:</span>
                <span className="font-semibold text-slate-600">Not enabled</span>
              </div>
            </div>

            <div className="pt-3 border-t border-border flex justify-between items-baseline">
              <span className="text-sm font-bold text-navy-900">Order Total (not paid through Talel):</span>
              <span className="text-xl font-extrabold text-navy-900">
                {formatCurrency(order.totalAmount)}
              </span>
            </div>
          </div>
        </div>

        {/* Right Column (5 cols): Contextual Order Messages */}
        <div className="lg:col-span-5 space-y-4">
          <div className="card p-5 flex flex-col h-[520px]">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <MessageSquare size={17} className="text-accent" />
                <h3 className="text-sm font-bold text-navy-900">Order Messages</h3>
              </div>
              <span className="text-[11px] text-text-tertiary">Contextual Only</span>
            </div>

            <p className="text-[11px] text-text-secondary mt-2 mb-3 bg-slate-50 p-2 rounded-lg border border-slate-200">
              🔒 Direct personal contact information is restricted. All communications are bound to Order #{order.id}.
            </p>

            {/* Message Thread */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {conversation?.messages.length ? (
                conversation.messages.map((msg) => {
                  const isMe = msg.senderRole === 'client';

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-[10px] font-bold text-text-secondary">
                          {isMe ? 'You' : msg.senderName}
                        </span>
                        <span className="text-[9px] text-text-tertiary">
                          {formatDateTime(msg.timestamp)}
                        </span>
                      </div>
                      <div
                        className={`p-3 rounded-2xl max-w-[85%] text-xs leading-relaxed ${
                          isMe
                            ? 'bg-accent text-white rounded-tr-none'
                            : 'bg-surface-secondary text-navy-900 border border-border rounded-tl-none'
                        }`}
                      >
                        {msg.content}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-center text-text-tertiary">
                  <MessageSquare size={28} className="mb-2 opacity-50" />
                  <p className="text-xs">No order messages yet.</p>
                  <p className="text-[11px]">Send a note regarding packaging or timing.</p>
                </div>
              )}
            </div>

            {/* Input Form */}
            <form onSubmit={handleSendMessage} className="mt-3 pt-3 border-t border-border flex gap-2">
              <input
                type="text"
                placeholder="Message regarding this order..."
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                className="input-field text-xs py-2 flex-1"
              />
              <button
                type="submit"
                className="btn-accent px-3 py-2 shrink-0"
              >
                <Send size={15} />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ClientOrderDetail;

