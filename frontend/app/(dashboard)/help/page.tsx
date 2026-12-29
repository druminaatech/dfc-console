'use client'
import { useState, useEffect, useCallback } from 'react'
import {
  Search, Book, MessageCircle, Mail, Phone, Video,
  ChevronDown, Send, FileText, Zap, Users, CheckCircle,
  Ticket, Clock, AlertCircle, RefreshCw, X, HelpCircle,
} from 'lucide-react'
import { supportApi } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'

// ── Types ─────────────────────────────────────────────────────────────────────
interface SupportTicket {
  id: string
  ticketNo: string
  subject: string
  priority: string
  status: string
  category: string
  message: string
  createdAt: string
  resolution?: string
}

// ── Static data ───────────────────────────────────────────────────────────────
const quickLinks = [
  { icon: Book,     label: 'Documentation',  description: 'Complete user guide',  color: '#462C7D' },
  { icon: Video,    label: 'Video Tutorials', description: 'Step-by-step videos',  color: '#831C91' },
  { icon: FileText, label: 'Release Notes',   description: 'Latest updates',       color: '#D552A3' },
  { icon: Users,    label: 'Community',       description: 'Join discussions',     color: '#462C7D' },
]

const faqs = [
  {
    category: 'Getting Started', icon: Zap, color: '#10B981',
    questions: [
      { q: 'How do I add a new customer?', a: 'Navigate to Customers > Add Customer from the sidebar. Fill in the required information including name, contact details, and address. Click Save to create the customer profile.' },
      { q: 'How do I create a loan application?', a: 'Go to Loans > Add Loan. Select the customer, enter loan amount, interest rate, tenure, and other details. Submit for approval.' },
      { q: 'How do I approve a loan?', a: 'Navigate to Loans > Pending Approval. Review the loan details and click Approve or Reject based on your assessment.' },
    ],
  },
  {
    category: 'EMI & Payments', icon: CheckCircle, color: '#3B82F6',
    questions: [
      { q: 'How do I collect EMI payments?', a: 'Go to EMI > EMI Collection. Search for the customer, select the loan, enter the payment amount, and choose the payment method. Click Submit to record the payment.' },
      { q: 'How do I view EMI schedule?', a: 'Navigate to EMI > EMI Calendar to view all upcoming and overdue EMI payments in a calendar format.' },
      { q: 'What happens if a customer misses an EMI?', a: 'The system automatically marks it as overdue and sends notifications. You can view all overdue payments in Reports > Outstanding Dues.' },
    ],
  },
  {
    category: 'Reports & Analytics', icon: FileText, color: '#F59E0B',
    questions: [
      { q: 'How do I generate reports?', a: 'Navigate to Reports section and select the type of report you need. Apply filters for date range, branch, or employee. Click Generate to view or download the report.' },
      { q: 'Can I export data to Excel?', a: 'Yes, most reports and tables have an export option. Click the download icon and select your preferred format (Excel, PDF, or CSV).' },
    ],
  },
  {
    category: 'Account & Settings', icon: Users, color: '#8B5CF6',
    questions: [
      { q: 'How do I change my password?', a: 'Go to Settings > Security. Enter your current password, then your new password twice. Click Update Password to save changes.' },
      { q: 'How do I manage notification preferences?', a: 'Navigate to Settings > Notifications. Toggle the switches for different notification types based on your preferences.' },
    ],
  },
]

const STATUS_COLORS: Record<string, string> = {
  OPEN: '#3B82F6', IN_PROGRESS: '#F59E0B', RESOLVED: '#10B981', CLOSED: '#6B7280',
}
const PRIORITY_COLORS: Record<string, string> = {
  LOW: '#10B981', MEDIUM: '#3B82F6', HIGH: '#F59E0B', URGENT: '#EF4444',
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function HelpPage() {
  const user = useAuthStore((s) => s.user)

  const [searchQuery, setSearchQuery] = useState('')
  const [expandedFaq, setExpandedFaq] = useState<string | null>(null)
  const [activeTab, setActiveTab]     = useState<'faq' | 'tickets' | 'submit'>('faq')

  const [tickets, setTickets]               = useState<SupportTicket[]>([])
  const [ticketsLoading, setTicketsLoading] = useState(false)
  const [ticketsError, setTicketsError]     = useState('')

  const [form, setForm] = useState({
    name: user?.name || '', email: user?.email || '',
    subject: '', priority: 'medium', category: 'General', message: '',
  })
  const [submitting, setSubmitting]       = useState(false)
  const [submitError, setSubmitError]     = useState('')
  const [submitSuccess, setSubmitSuccess] = useState('')

  const fetchTickets = useCallback(async () => {
    setTicketsLoading(true)
    setTicketsError('')
    try {
      const data: any = await supportApi.getMyTickets({ limit: 20 })
      setTickets(data?.tickets || [])
    } catch (e: any) {
      setTicketsError(e.message || 'Failed to load tickets')
    } finally {
      setTicketsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'tickets') fetchTickets()
  }, [activeTab, fetchTickets])

  useEffect(() => {
    if (user) setForm((f) => ({ ...f, name: user.name || f.name, email: user.email || f.email }))
  }, [user])

  const handleSubmit = async () => {
    if (!form.name || !form.email || !form.subject || !form.message) {
      setSubmitError('Please fill in all required fields.')
      return
    }
    setSubmitting(true)
    setSubmitError('')
    setSubmitSuccess('')
    try {
      const res: any = await supportApi.submitTicket(form)
      setSubmitSuccess(`Ticket ${res?.ticketNo || ''} submitted successfully! We'll get back to you soon.`)
      setForm((f) => ({ ...f, subject: '', message: '', priority: 'medium', category: 'General' }))
    } catch (e: any) {
      setSubmitError(e.message || 'Failed to submit ticket. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const filteredFaqs = faqs
    .map((cat) => ({
      ...cat,
      questions: cat.questions.filter(
        (q) =>
          q.q.toLowerCase().includes(searchQuery.toLowerCase()) ||
          q.a.toLowerCase().includes(searchQuery.toLowerCase()),
      ),
    }))
    .filter((cat) => cat.questions.length > 0)

  return (
    <div className="space-y-8">
      <style>{`
        .help-field {
          background: var(--form-field);
          color: var(--text-primary);
          border-color: var(--border);
        }
        .help-field:focus { border-color: var(--accent); }
        .help-field option { background: var(--form-field); color: var(--text-primary); }
      `}</style>
      {/* Header */}
      <div className="text-center">
        <h1 className="text-2xl font-bold mb-2 [color:var(--text-primary)]" >
          Help &amp; Support
        </h1>
        <p className="[color:var(--text-secondary)]">
          We are here to help you get the most out of Dada Finance &amp; Corporation
        </p>
      </div>

      {/* Search */}
      <div className="max-w-2xl mx-auto">
        <div className="relative">
          <Search size={20} className="absolute left-4 top-1/2 -translate-y-1/2 [color:var(--text-secondary)]"  />
          <input
            type="text"
            placeholder="Search FAQs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-12 pr-6 py-4 text-base rounded-xl border-2 outline-none transition-all shadow-sm [background:var(--form-field)] [color:var(--text-primary)]"
            style={{ borderColor: searchQuery ? 'var(--accent)' : 'var(--border)' }}
          />
        </div>
      </div>

      {/* Quick Links */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {quickLinks.map((link) => {
          const Icon = link.icon
          return (
            <button
              key={link.label}
              className="group p-6 rounded-xl border transition-all text-left [background:var(--card)] [border-color:var(--border)]"
              
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = link.color
                e.currentTarget.style.transform = 'translateY(-4px)'
                e.currentTarget.style.boxShadow = `0 8px 24px ${link.color}30`
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border)'
                e.currentTarget.style.transform = 'translateY(0)'
                e.currentTarget.style.boxShadow = 'none'
              }}
            >
              <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-4" style={{ background: `${link.color}20` }}>
                <Icon size={24} style={{ color: link.color }} />
              </div>
              <h3 className="text-base font-semibold mb-1 [color:var(--text-primary)]" >{link.label}</h3>
              <p className="text-sm [color:var(--text-secondary)]" >{link.description}</p>
            </button>
          )
        })}
      </div>

      {/* Tabs */}
      <div className="rounded-xl border overflow-hidden [background:var(--card)] [border-color:var(--border)]" >
        <div className="flex border-b [border-color:var(--border)]" >
          {([
            { key: 'faq',     label: 'FAQs',         icon: HelpCircle },
            { key: 'tickets', label: 'My Tickets',    icon: Ticket },
            { key: 'submit',  label: 'Submit Ticket', icon: Send },
          ] as const).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className="flex items-center gap-2 px-6 py-4 text-sm font-semibold transition-colors"
              style={{
                color: activeTab === key ? 'var(--accent)' : 'var(--text-secondary)',
                borderBottom: activeTab === key ? '2px solid var(--accent)' : '2px solid transparent',
                background: activeTab === key ? 'var(--accent-tint)' : 'transparent',
              }}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>

        <div className="p-6">
          {/* ── FAQ Tab ── */}
          {activeTab === 'faq' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {filteredFaqs.length === 0 ? (
                <p className="col-span-2 text-center py-8 [color:var(--text-secondary)]" >
                  No FAQs match your search.
                </p>
              ) : filteredFaqs.map((category) => {
                const CategoryIcon = category.icon
                return (
                  <div key={category.category} className="rounded-xl border p-5 [border-color:var(--border)]" >
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: `${category.color}20` }}>
                        <CategoryIcon size={18} style={{ color: category.color }} />
                      </div>
                      <h3 className="text-base font-semibold [color:var(--text-primary)]" >{category.category}</h3>
                    </div>
                    <div className="space-y-2">
                      {category.questions.map((faq, idx) => {
                        const key = `${category.category}-${idx}`
                        const open = expandedFaq === key
                        return (
                          <div key={idx} className="rounded-lg overflow-hidden border [border-color:var(--border)]" >
                            <button
                              onClick={() => setExpandedFaq(open ? null : key)}
                              className="w-full flex items-start gap-3 p-3 text-left transition-colors"
                              style={{ background: open ? 'var(--hover)' : 'var(--card)' }}
                            >
                              <ChevronDown
                                size={16}
                                className="flex-shrink-0 mt-0.5 transition-transform [color:var(--accent)]"
                                style={{ transform: open ? 'rotate(180deg)' : 'rotate(0)' }}
                              />
                              <span className="text-sm font-medium [color:var(--text-primary)]" >{faq.q}</span>
                            </button>
                            {open && (
                              <div className="px-4 pb-3 pl-10 [background:var(--hover)]" >
                                <p className="text-sm leading-relaxed [color:var(--text-secondary)]" >{faq.a}</p>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* ── My Tickets Tab ── */}
          {activeTab === 'tickets' && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold [color:var(--text-primary)]" >My Support Tickets</h2>
                <button
                  onClick={fetchTickets}
                  disabled={ticketsLoading}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors [border-color:var(--border)] [color:var(--accent)] [background:var(--card)]"
                  
                >
                  <RefreshCw size={14} className={ticketsLoading ? 'animate-spin' : ''} />
                  Refresh
                </button>
              </div>

              {ticketsError && (
                <div className="flex items-center gap-2 p-3 rounded-lg mb-4 text-sm [background:var(--error-tint)] [color:var(--error)]" >
                  <AlertCircle size={16} /> {ticketsError}
                </div>
              )}

              {ticketsLoading ? (
                <div className="flex items-center justify-center py-16 [color:var(--text-secondary)]" >
                  <RefreshCw size={24} className="animate-spin mr-2" /> Loading tickets...
                </div>
              ) : tickets.length === 0 ? (
                <div className="text-center py-16">
                  <Ticket size={48} className="mx-auto mb-3 [color:var(--border)]"  />
                  <p className="font-medium [color:var(--text-secondary)]" >No tickets yet</p>
                  <p className="text-sm mt-1 [color:var(--text-secondary)]" >Submit a ticket if you need help</p>
                  <button
                    onClick={() => setActiveTab('submit')}
                    className="mt-4 px-4 py-2 rounded-lg text-sm font-semibold text-white [background:linear-gradient(135deg,_#462C7D,_#831C91)]"
                    
                  >
                    Submit a Ticket
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {tickets.map((ticket) => (
                    <div key={ticket.id} className="border rounded-xl p-4 [border-color:var(--border)] [background:var(--surface)]" >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="text-xs font-mono font-bold [color:var(--accent)]" >{ticket.ticketNo}</span>
                            <span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{ background: `${STATUS_COLORS[ticket.status] || '#6B7280'}20`, color: STATUS_COLORS[ticket.status] || '#6B7280' }}>
                              {ticket.status.replace('_', ' ')}
                            </span>
                            <span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{ background: `${PRIORITY_COLORS[ticket.priority] || '#6B7280'}20`, color: PRIORITY_COLORS[ticket.priority] || '#6B7280' }}>
                              {ticket.priority}
                            </span>
                          </div>
                          <p className="text-sm font-semibold truncate [color:var(--text-primary)]" >{ticket.subject}</p>
                          <p className="text-xs mt-1 line-clamp-1 [color:var(--text-secondary)]" >{ticket.message}</p>
                          {ticket.resolution && (
                            <div className="mt-2 p-2 rounded-lg text-xs [background:var(--success-tint)] [color:var(--success)]" >
                              <span className="font-semibold">Resolution: </span>{ticket.resolution}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 text-xs whitespace-nowrap [color:var(--text-secondary)]" >
                          <Clock size={12} />
                          {new Date(ticket.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Submit Ticket Tab ── */}
          {activeTab === 'submit' && (
            <div className="max-w-2xl">
              <h2 className="text-lg font-semibold mb-5 [color:var(--text-primary)]" >Submit a Support Ticket</h2>

              {submitSuccess && (
                <div className="flex items-start gap-2 p-3 rounded-lg mb-5 text-sm [background:var(--success-tint)] [color:var(--success)]" >
                  <CheckCircle size={16} className="mt-0.5 flex-shrink-0" />
                  <span>{submitSuccess}</span>
                  <button onClick={() => setSubmitSuccess('')} className="ml-auto"><X size={14} /></button>
                </div>
              )}

              {submitError && (
                <div className="flex items-start gap-2 p-3 rounded-lg mb-5 text-sm [background:var(--error-tint)] [color:var(--error)]" >
                  <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                  <span>{submitError}</span>
                  <button onClick={() => setSubmitError('')} className="ml-auto"><X size={14} /></button>
                </div>
              )}

              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field label="Your Name" required>
                    <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Enter your name" className={inputCls} />
                  </Field>
                  <Field label="Email Address" required>
                    <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="your@email.com" className={inputCls} />
                  </Field>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field label="Category">
                    <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                      {['General', 'Loan', 'EMI', 'Customer', 'Report', 'Account', 'Technical', 'Other'].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Priority">
                    <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputCls}>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </Field>
                </div>

                <Field label="Subject" required>
                  <input type="text" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Brief description of your issue" className={inputCls} />
                </Field>

                <Field label="Message" required>
                  <textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Describe your issue in detail..." rows={5} className={`${inputCls} resize-none`} />
                </Field>

                <div className="flex justify-end">
                  <button
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="flex items-center gap-2 px-6 py-2.5 rounded-lg text-white font-semibold transition-all disabled:opacity-60 [background:linear-gradient(135deg,_#462C7D,_#831C91)]"
                    
                  >
                    {submitting ? <RefreshCw size={16} className="animate-spin" /> : <Send size={16} />}
                    {submitting ? 'Submitting...' : 'Submit Ticket'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Contact Info */}
      <div>
        <h2 className="text-xl font-bold mb-4 [color:var(--text-primary)]" >Contact Support</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { icon: Phone,         label: 'Phone Support', value: '+91 98765 43210',         sub: 'Mon–Fri, 9AM–6PM IST',     color: '#10B981', action: undefined },
            { icon: Mail,          label: 'Email Support', value: 'support@dadafinance.com', sub: 'Response within 24 hours', color: '#3B82F6', action: undefined },
            { icon: MessageCircle, label: 'Live Chat',     value: 'Start Chat',              sub: 'Available now',            color: '#8B5CF6', action: () => window.dispatchEvent(new Event('open-chatbot')) },
          ].map(({ icon: Icon, label, value, sub, color, action }) => (
            <div
              key={label}
              onClick={action}
              className="rounded-xl p-5 border text-center [background:var(--card)] [border-color:var(--border)]"
              style={{ cursor: action ? 'pointer' : 'default' }}
              onMouseEnter={(e) => { if (action) { e.currentTarget.style.borderColor = color; e.currentTarget.style.boxShadow = `0 8px 24px ${color}30` } }}
              onMouseLeave={(e) => { if (action) { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.boxShadow = 'none' } }}
            >
              <div className="w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-3" style={{ background: `${color}20` }}>
                <Icon size={28} style={{ color }} />
              </div>
              <h3 className="text-sm font-semibold mb-1 [color:var(--text-primary)]" >{label}</h3>
              <p className="text-base font-bold mb-0.5" style={{ color }}>
                {action ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: color }} />
                      <span className="relative inline-flex rounded-full h-2 w-2" style={{ background: color }} />
                    </span>
                    {value}
                  </span>
                ) : value}
              </p>
              <p className="text-xs [color:var(--text-secondary)]" >{sub}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-semibold mb-1.5 [color:var(--text-secondary)]" >
        {label} {required && <span className="[color:var(--error)]">*</span>}
      </label>
      {children}
    </div>
  )
}

const inputCls = 'help-field w-full px-4 py-2.5 rounded-lg border outline-none transition-all text-sm'
