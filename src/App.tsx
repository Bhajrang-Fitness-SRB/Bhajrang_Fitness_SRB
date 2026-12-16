import { Suspense, lazy, useCallback, useEffect, useState, type ChangeEvent, type CSSProperties, type FormEvent } from 'react';
import { Activity, Bot, Pencil, TrendingUp, ArrowLeft, Flame, Mail, MessageSquare, ArrowRight, BarChart3, Bell, Calculator, Check, CheckCircle2, ChevronRight, CircleDollarSign, ClipboardList, Clock3, CreditCard, Download, Dumbbell, FileText, KeyRound, LayoutDashboard, Lock, LogIn, LogOut, Maximize2, Menu, Minus, Plus, Radio, RefreshCw, Search, Settings, ShieldAlert, Skull, Smartphone, Sparkles, Target, Trash2, Upload, UserCheck, UserPlus, Users, Wallet, X, Zap, QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import Papa from 'papaparse';
import { supabase, type AttendanceLog, type Billing, type DayTemplateRow, type Inventory, type LapsedMember, type Lead, type Member, type Package, type PendingApproval, type SellingProduct, type SellingSale, type SellingStaff, type Staff, type WorkoutDayStruct, type WorkoutExerciseRow, type WorkoutExerciseStruct, type WorkoutPlanRow } from './lib/supabase';
import { Kiosk } from './components/Kiosk';
import { PackagePicker } from './components/PackagePicker';
import { UpiQr } from './components/UpiQr';
import { isValidVpa } from './lib/upi';
import { FaceAdmin } from './components/FaceAdmin';
import { Avatar, MemberFaceScan, FaceScanRequestsDesk } from './components/MemberFace';
import { AgentDesk } from './components/AgentDesk';
import { downloadInvoicePdf, invoiceStatus, sendInvoice, type InvoiceResult } from './lib/invoice';
const MemberRewards = lazy(() => import('./components/MemberRewards').then(m => ({ default: m.MemberRewards })));
const ReferralDesk = lazy(() => import('./components/ReferralDesk').then(m => ({ default: m.ReferralDesk })));
const RetentionDesk = lazy(() => import('./components/RetentionDesk').then(m => ({ default: m.RetentionDesk })));
const SocialInbox = lazy(() => import('./components/SocialInbox').then(m => ({ default: m.SocialInbox })));
const GymQr = lazy(() => import('./components/GymQr').then(m => ({ default: m.GymQr })));
const GateScan = lazy(() => import('./components/GateScan').then(m => ({ default: m.GateScan })));
const ApiConnections = lazy(() => import('./connections/ApiConnections').then(m => ({ default: m.ApiConnections })));
const AgentHub = lazy(() => import('./agent-hub/AgentHub').then(m => ({ default: m.AgentHub })));
const AstroMaster = lazy(() => import('./components/AstroMaster').then(m => ({ default: m.AstroMaster })));
import { MoneyDesk, ExpenseModal as MoneyExpenseModal } from './components/MoneyDesk';
import { ExerciseVisual, VideoGuideLink } from './components/ExerciseVisual';
import { RenewMembershipModal, MembershipCard, addMonthsClamped, todayIST, fmtDay, type LiveMembership } from './components/RenewalDesk';
import { ApplicationEditModal, ApprovalResultCard, IssueChips, checkApplication, normMobile } from './components/ApprovalTools';
import { InstallBanner, InstallHub } from './components/InstallHub';
import { FinesDesk, MyFines, RuleBookEditor, RuleBookView } from './components/RulesFines';

type Path = '/' | '/warrior' | '/kiosk' | '/villain' | '/join' | '/selling' | '/install' | '/404';
type AdminTab = 'overview' | 'attendance' | 'join' | 'approvals' | 'members' | 'reminders' | 'gymqr' | 'retention' | 'referrals' | 'notices' | 'billing' | 'rules' | 'fines' | 'expenses' | 'inventory' | 'ai' | 'diary' | 'flyers' | 'leads' | 'workouts' | 'memberpass';
const VILLAIN_SESSION_KEY = 'rbf_villain_unlocked';
const ADMIN_SESSION_KEY = 'rbf_admin_pass';
// Edge functions (WhatsApp, email, push, AI coach) require the staff/owner passcode.
const adminPass = () => sessionStorage.getItem(ADMIN_SESSION_KEY) || sessionStorage.getItem(VILLAIN_SESSION_KEY) || '';

const money = (value: number | null | undefined) => `₹${(value ?? 0).toLocaleString('en-IN')}`;
const daysLeft = (expiry: string | null) => expiry ? Math.max(0, Math.ceil((new Date(expiry).getTime() - Date.now()) / 86400000)) : 0;
const toCsv = (rows: Record<string, unknown>[]) => { if (!rows.length) return ''; const headers = Object.keys(rows[0]); const lines = [headers.join(','), ...rows.map(r => headers.map(h => JSON.stringify(r[h] ?? '')).join(','))]; return lines.join('\n'); };
const downloadCsv = (name: string, rows: Record<string, unknown>[]) => { const csv = toCsv(rows); if (!csv) return; const blob = new Blob([csv], { type: 'text/csv' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); };

/** Phones (Android Chrome) forbid `new Notification()`; they need the service worker. Falls back to an in-app toast. */
async function showLocalNotification(title: string, body: string, fallback: () => void): Promise<void> {
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) { await reg.showNotification(title, { body, icon: '/brand/icon-192.png' }); return; }
    new Notification(title, { body });
  } catch { fallback(); }
}

function usePath(): [Path, (p: Path) => void] {
  const normalize = (raw: string): Path => { const p = raw.replace(/\/+$/, '') || '/'; return p === '/administration' ? '/' : ['/', '/warrior', '/kiosk', '/villain', '/join', '/selling', '/install'].includes(p) ? (p as Path) : p === '/index.html' ? '/' : '/404'; };
  const [path, setPath] = useState<Path>(() => normalize(window.location.pathname));
  useEffect(() => { const onPop = () => setPath(normalize(window.location.pathname)); window.addEventListener('popstate', onPop); return () => window.removeEventListener('popstate', onPop); }, []);
  useEffect(() => { if (window.location.pathname === '/administration') window.history.replaceState({}, '', '/'); }, []);
  const navigate = useCallback((p: Path) => { window.history.pushState({}, '', p); setPath(p); }, []);
  return [path, navigate];
}

export default function App() {
  const [path, navigate] = usePath();
  const [toast, setToast] = useState('');
  const [showSplash, setShowSplash] = useState(() => !sessionStorage.getItem('rbf_splash_seen'));
  const [splashLeaving, setSplashLeaving] = useState(false);
  useEffect(() => {
    if (!showSplash) return;
    const leave = window.setTimeout(() => setSplashLeaving(true), 1400);
    const hide = window.setTimeout(() => { setShowSplash(false); sessionStorage.setItem('rbf_splash_seen', '1'); }, 2000);
    return () => { window.clearTimeout(leave); window.clearTimeout(hide); };
  }, [showSplash]);
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 3500); };
  const home = () => navigate('/');
  useEffect(() => {
    const role = path === '/warrior' ? 'warrior' : path === '/kiosk' ? 'kiosk' : path === '/villain' ? 'admin' : 'staff';
    const titles: Record<string, string> = { warrior: 'Warrior', kiosk: 'Kiosk', admin: 'Admin', staff: 'Staff' };
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (link && !link.href.endsWith(`/manifest-${role}.webmanifest`)) link.href = `/manifest-${role}.webmanifest`;
    const touch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (touch) touch.href = `/brand/apple-touch-${role}.png`;
    const pageTitles: Partial<Record<Path, string>> = { '/join': 'Join Bhajrang Fitness', '/install': 'Get the apps · Bhajrang Fitness', '/selling': 'Shop · Bhajrang Fitness', '/404': 'Page not found · Bhajrang Fitness' };
    document.title = pageTitles[path] ?? `Bhajrang ${titles[role]}`;
    // Only the public Join page should appear in search results; desk, owner, kiosk and member screens stay out.
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.appendChild(robots); }
    robots.content = path === '/join' ? 'index, follow' : 'noindex, nofollow';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'apple-mobile-web-app-title'; document.head.appendChild(meta); }
    meta.content = titles[role];
  }, [path]);
  return <div className="app">
    <div className="bg-watermark" />
    {showSplash && <div className={`splash${splashLeaving ? ' leaving' : ''}`}><img src="/brand/splash.jpg" alt="Bhajrang Fitness" /></div>}
    {path === '/' && <AdminGate notify={notify} />}
    {path === '/warrior' && <Portal onBack={home} notify={notify} />}
    {path === '/kiosk' && <Kiosk onBack={home} notify={notify} />}
    {path === '/villain' && <VillainGate onBack={home} notify={notify} />}
    {path === '/join' && <PublicSignup />}
    {path === '/selling' && <Selling onBack={home} notify={notify} />}
    {path === '/install' && <InstallHub notify={notify} />}
    {path === '/404' && <NotFound />}
    <InstallBanner path={path} />
    {toast && <div className="toast">{toast}</div>}
  </div>;
}

function Brand({ center }: { center?: boolean }) { return <div className="brand" style={center ? { justifyContent: 'center' } : undefined}><img src="/brand/logo-sm.png" alt="Bhajrang Fitness logo" className="brand-logo" width={66} height={44} /></div>; }
function NotFound() {
  return <main className="notfound"><div className="card">
    <Brand center />
    <p className="eyebrow" style={{ marginTop: 20 }}>Error 404</p>
    <h1 className="title">Page not found.</h1>
    <p className="sub">This link is broken or the page has moved.</p>
    <div style={{ display: 'grid', gap: 10, marginTop: 22 }}>
      <a className="button cyan" style={{ justifyContent: 'center' }} href="/warrior"><LogIn size={15} /> Member login</a>
      <a className="button ghost" style={{ justifyContent: 'center' }} href="/join"><UserPlus size={15} /> Join Bhajrang Fitness</a>
    </div>
  </div></main>;
}
function Header({ onBack }: { onBack?: () => void }) { return <header className="topbar"><div style={{display:'flex',alignItems:'center',gap:18}}>{onBack && <button className="button ghost" onClick={onBack} style={{padding:'8px 10px',minWidth:44,minHeight:44,justifyContent:'center'}} aria-label="Back"><ArrowLeft size={16}/></button>}<Brand /></div><div className="top-actions"><span className="status-dot"><i className="dot"/> SYSTEMS ONLINE</span></div></header>; }


function AdminGate({ notify }: { notify: (m: string) => void }) {
  const [passcode, setPasscode] = useState<string | null>(() => sessionStorage.getItem(ADMIN_SESSION_KEY));
  const [pass, setPass] = useState(''); const [error, setError] = useState(''); const [checking, setChecking] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!pass.trim()) { setError('Please enter your passcode.'); return; }
    setChecking(true);
    const { data } = await supabase.rpc('verify_admin_access', { p_passcode: pass });
    setChecking(false);
    if (data) { sessionStorage.setItem(ADMIN_SESSION_KEY, pass); setPasscode(pass); }
    else { setError('Incorrect passcode.'); setPass(''); }
  };
  const lock = () => { sessionStorage.removeItem(ADMIN_SESSION_KEY); setPasscode(null); setPass(''); };
  if (passcode) return <Admin passcode={passcode} onLock={lock} notify={notify} />;
  return <main className="portal-login"><div className="card" style={{ maxWidth: 380, margin: '10vh auto' }}>
    <Brand center />
    <p className="eyebrow" style={{ textAlign: 'center', marginTop: 20 }}>Reception desk</p>
    <h1 className="title" style={{ textAlign: 'center' }}>Staff login.</h1>
    <p className="sub" style={{ textAlign: 'center' }}>Enter your staff or owner passcode to open the desk.</p>
    <form onSubmit={submit} style={{ marginTop: 24 }}>
      <div className="field"><label htmlFor="staff-pass">Passcode</label><input id="staff-pass" autoFocus required type="password" inputMode="numeric" autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} placeholder="••••••" aria-invalid={!!error} aria-describedby={error ? 'staff-pass-err' : undefined} /></div>
      {error && <p id="staff-pass-err" className="error" role="alert" style={{ fontSize: 12 }}>{error}</p>}
      <button className="button primary" style={{ width: '100%', justifyContent: 'center', marginTop: 18 }} disabled={checking}><Lock size={15} /> {checking ? 'Checking...' : 'Unlock desk'}</button>
    </form>
  </div></main>;
}
function Admin({ passcode, onLock, notify }: { passcode: string; onLock: () => void; notify: (m: string) => void }) {
 const [tab,setTab]=useState<AdminTab>('overview'); const [members,setMembers]=useState<Member[]>([]); const [pending,setPending]=useState<PendingApproval[]>([]); const [billing,setBilling]=useState<Billing[]>([]); const [attendance,setAttendance]=useState<AttendanceLog[]>([]); const [expenses,setExpenses]=useState<{id:number;expense_name:string|null;amount:number|null;expense_date:string|null}[]>([]); const [loading,setLoading]=useState(true); const [showExpense,setShowExpense]=useState(false); const [navOpen,setNavOpen]=useState(false); const selectTab=(t:AdminTab)=>{setTab(t);setNavOpen(false)};
 const load=useCallback(async()=>{setLoading(true); const [m,p,b,a,e]=await Promise.all([supabase.rpc('admin_list_members',{p_passcode:passcode}),supabase.rpc('admin_list_pending_approvals',{p_passcode:passcode}),supabase.rpc('admin_list_billing',{p_passcode:passcode}),supabase.rpc('admin_list_attendance',{p_passcode:passcode,p_limit:2000}),supabase.rpc('admin_list_expenses',{p_passcode:passcode})]); if(m.data)setMembers(m.data);if(p.data)setPending(p.data);if(b.data)setBilling(b.data);if(a.data)setAttendance(a.data);if(e.data)setExpenses(e.data);setLoading(false)},[passcode]); useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),10000);return()=>window.clearInterval(timer)},[load]);
 const active=members.filter(m=>daysLeft(m.expiry_date)>0).length, present=attendance.filter(x=>x.punch_in_time&&new Date(x.punch_in_time).toDateString()===new Date().toDateString()&&!x.punch_out_time).length;
 const dueCount=billing.filter(x=>(x.due??0)>0).length;
 const renewalsSoon=members.filter(m=>{const d=daysLeft(m.expiry_date);return d>0&&d<=7}).length;
 const birthdaysSoon=members.filter(m=>isBirthdaySoon(m.dob,7)).length;
 const [approvingIds,setApprovingIds]=useState<number[]>([]);
 const [approvedInfo,setApprovedInfo]=useState<{name:string;whatsapp:string;member_id:string;passcode:string}|null>(null);
 const finalizeApproval=async(item:PendingApproval,opts:{packageName:string;amount:number;discount:number;paid:number;months:number;joiningDate:string;expiryDate:string})=>{
   const id=item.id;
   if(approvingIds.includes(id))return false;
   setApprovingIds(ids=>[...ids,id]);
   const {data:approvedData,error}=await supabase.rpc('approve_member',{p_passcode:passcode,p_approval_id:id,p_package_name:opts.packageName,p_amount:opts.amount,p_package_months:opts.months,p_discount:opts.discount,p_paid:opts.paid,p_joining_date:opts.joiningDate,p_expiry_date:opts.expiryDate});
   setApprovingIds(ids=>ids.filter(x=>x!==id));
   if(error){
     if(error.message?.includes('No pending approval')){notify(`${item.name||'This applicant'} was already approved — refreshing the list.`);void load();return false}
     if(error.message?.includes('INVALID_MOBILE')){notify('The mobile number is invalid — use Edit to correct it first.');return false}
     if(error.message?.includes('DUPLICATE_MOBILE')){notify(error.message.replace(/^.*DUPLICATE_MOBILE:\s*/,'Duplicate: '));return false}
     const em=error.message||'';
     if(em.includes('Access denied')){notify('Your login was not accepted. Log in again, then retry the approval.');return false}
     if(em.includes('PACKAGE_REQUIRED')||em.includes('INVALID_AMOUNT')){notify(em.replace(/^.*?(PACKAGE_REQUIRED|INVALID_AMOUNT):\s*/,''));return false}
     if(em.includes('PT package not found')){notify('That personal-training package was not found. Choose another or clear it.');return false}
     notify(`Approval failed: ${(em||'unknown error').slice(0,140)}`);return false
   }
   setPending(p=>p.filter(x=>x.id!==id));
   const ai=approvedData as {member_id:string;passcode:string}|null; if(ai)setApprovedInfo({name:item.name||'Warrior',whatsapp:item.whatsapp||item.mobile,member_id:ai.member_id,passcode:ai.passcode});
   notify(`${item.name||'Warrior'} approved and vault created.`);pingTelegram(`✅ Approved: ${item.name||'Warrior'} — application #${id}.`);if(ai){void sendInvoice({passcode,kind:'registration',memberId:ai.member_id,memberPasscode:ai.passcode,email:item.email||undefined}).then(res=>{notify(`${item.name||'Warrior'}: ${invoiceStatus(res,item.name||'the member')}`);if(!res.ok&&item.email)sendCloudEmail(item.email,item.name||'Warrior','Welcome to Bhajrang Fitness!',`Hi ${item.name||'there'},\n\nYour membership at Bhajrang Fitness has been approved. Log in at the Warrior app with your ID and passcode (sent separately) to see your gate pass, membership status, and more.\n\nSee you at the gym!\nTeam Bhajrang Fitness`)})}void load();return true
 };
 return <><Header/>{approvedInfo&&<ApprovalResultCard info={approvedInfo} notify={notify} onClose={()=>setApprovedInfo(null)}/>}<button className="mobile-menu-btn" onClick={()=>setNavOpen(true)}><Menu size={18}/> Menu</button><div className="shell">{navOpen&&<div className="nav-backdrop" onClick={()=>setNavOpen(false)}/>}<aside className={navOpen?'sidebar open':'sidebar'}><button className="close mobile-close" onClick={()=>setNavOpen(false)}><X/></button><div className="side-label">Reception desk</div><nav className="nav">{([['overview','Overview',LayoutDashboard],['attendance','Manual Attendance',UserCheck],['join','New Member / Join',UserPlus],['approvals','Approvals',Bell],['members','Warriors',Users],['memberpass','Member Passcodes',KeyRound],['retention','Renewals & Churn',TrendingUp],['referrals','Referrals',Users],['gymqr','Gym QR',QrCode],['reminders','Due & Birthday Reminders',Bell],['notices','Notices & Freeze',Bell],['billing','Billing',CreditCard],['expenses','Expenses',Wallet],['inventory','Store Inventory',Dumbbell],['leads','Leads & Recovery',Search],['workouts','Workout Hub',Dumbbell],['rules','Rule Book',FileText],['fines','Fines & Punishments',ShieldAlert],['diary','Diary',FileText],['flyers','Flyer Studio',Sparkles],['ai','Omni AI Hub',Sparkles]] as const).map(([key,label,Icon])=><button key={key} className={tab===key?'active':''} onClick={()=>selectTab(key)}><Icon size={16}/>{label}{key==='approvals'&&pending.length>0&&<span className="pill red" style={{marginLeft:'auto',padding:'3px 6px'}}>{pending.length}</span>}</button>)}</nav><div style={{marginTop:24,padding:'0 14px',display:'flex',flexDirection:'column',gap:8}}><a href="/villain" className="button ghost" style={{width:'100%',justifyContent:'center',fontSize:11}}><Skull size={13}/> Owner vault</a><button onClick={onLock} className="button ghost" style={{width:'100%',justifyContent:'center',fontSize:11}}><Lock size={13}/> Lock desk</button></div><div style={{marginTop:16,padding:'0 14px',color:'#607083',fontSize:11,lineHeight:1.6}}>Live sync active<br/><span style={{color:'#36d8d3'}}>Polling every 10 seconds</span></div><img src="/brand/team-badge.png" alt="RB Warriors" className="team-badge-mini" /></aside><main className="content">{tab==='overview'&&<Overview loading={loading} members={members} pending={pending} active={active} present={present} dueCount={dueCount} renewalsSoon={renewalsSoon} birthdaysSoon={birthdaysSoon} onApprovals={()=>selectTab('approvals')} onRefresh={load}/>} {tab==='attendance'&&<ManualAttendance members={members} attendance={attendance} notify={notify} onRefresh={load}/>} {tab==='join'&&<JoinMember passcode={passcode} notify={notify} onRefresh={load}/>} {tab==='approvals'&&<Approvals pending={pending} members={members} passcode={passcode} notify={notify} onChanged={()=>void load()} onApprove={finalizeApproval} approvingIds={approvingIds}/>} {tab==='members'&&<Members members={members} passcode={passcode} onRefresh={load} notify={notify}/>} {tab==='memberpass'&&<MemberVaultAccess members={members} passcode={passcode} notify={notify}/>} {tab==='retention'&&<Suspense fallback={<div className="card empty">Loading…</div>}><RetentionDesk passcode={passcode} notify={notify}/></Suspense>} {tab==='referrals'&&<Suspense fallback={<div className="card empty">Loading…</div>}><ReferralDesk passcode={passcode} notify={notify}/></Suspense>} {tab==='gymqr'&&<Suspense fallback={<div className="card empty">Loading…</div>}><GymQr passcode={passcode} notify={notify}/></Suspense>} {tab==='reminders'&&<Reminders members={members} billing={billing} notify={notify}/>} {tab==='notices'&&<NoticesDesk notify={notify}/>} {tab==='billing'&&<BillingView billing={billing} members={members} onRefresh={load} passcode={passcode} notify={notify}/>} {tab==='expenses'&&<Expenses expenses={expenses} onAdd={()=>setShowExpense(true)} onRefresh={load}/>} {tab==='inventory'&&<StoreInventory notify={notify}/>} {tab==='leads'&&<Leads passcode={passcode} notify={notify}/>} {tab==='rules'&&<RuleBookView/>}{tab==='fines'&&<FinesDesk passcode={passcode} members={members} isOwner={false} notify={notify}/>}{tab==='workouts'&&<WorkoutHubShared passcode={passcode} allowedTiers={['basic']} members={members} notify={notify}/>} {tab==='diary'&&<Diary notify={notify}/>} {tab==='flyers'&&<FlyerStudio notify={notify}/>} {tab==='ai'&&<AIHub members={members} notify={notify}/>}</main></div>{showExpense&&<MoneyExpenseModal passcode={passcode} notify={notify} onClose={()=>setShowExpense(false)} onSaved={()=>{setShowExpense(false);notify('Expense logged.');void load()}}/>}</>;
}

function Overview(p:{loading:boolean;members:Member[];pending:PendingApproval[];active:number;present:number;dueCount:number;renewalsSoon:number;birthdaysSoon:number;onApprovals:()=>void;onRefresh:()=>void}) { return <><div className="page-head"><div><p className="eyebrow">Reception desk</p><h1 className="title">Good morning.</h1><p className="sub">Today's floor at a glance — financial reports live in the owner vault.</p></div><button className="button" onClick={p.onRefresh}><RefreshCw size={15}/> Sync now</button></div><div className="grid stats"><Stat icon={Users} label="Total warriors" value={p.members.length} foot={`${p.active} active memberships`} color="var(--gold)"/><Stat icon={Activity} label="On floor now" value={p.present} foot="Live attendance" color="var(--cyan)"/><Stat icon={Bell} label="Pending review" value={p.pending.length} foot="Needs your attention" color="var(--red)"/><Stat icon={Clock3} label="Dues to collect" value={p.dueCount} foot="Members with balance" color="var(--gold)"/></div><div className="grid layout-2"><div className="card"><div className="card-title">Renewals due soon <span>Next 7 days</span></div><div className="stat-value" style={{color:'var(--cyan)'}}>{p.renewalsSoon}</div><div className="result-label">Check the Reminders tab to notify them</div></div><div className="card"><div className="card-title">Birthdays this week <span>Send wishes</span></div><div className="stat-value" style={{color:'var(--gold)'}}>{p.birthdaysSoon}</div><div className="result-label">Check the Reminders tab for ready-made messages</div></div></div>{p.pending.length>0&&<div className="card" style={{marginTop:20}}><div className="card-title">Verification queue <span>Action required</span></div>{p.pending.slice(0,4).map(x=><div className="activity-item" style={{marginBottom:16}} key={x.id}><div className="activity-icon" style={{color:'var(--gold)'}}><Clock3 size={15}/></div><div className="activity-copy"><b>{x.name||'Unnamed applicant'}</b><small>{x.mobile} · {x.created_at?new Date(x.created_at).toLocaleDateString():'Recently'}</small></div><span className="pill red" style={{marginLeft:'auto'}}>NEW</span></div>)}<button className="button ghost" onClick={p.onApprovals} style={{width:'100%',justifyContent:'center',marginTop:8}}>Review queue <ArrowRight size={14}/></button></div>}</>; }
function Stat({icon:Icon,label,value,foot,color}:{icon:typeof Users;label:string;value:string|number;foot:string;color:string}){return <div className="card stat" style={{'--accent':color} as CSSProperties}><div className="stat-top"><span>{label}</span><Icon size={17} color={color}/></div><div className="stat-value">{value}</div><div className="stat-foot" style={{color}}>{foot}</div></div>}

function Approvals({pending,members,passcode,notify,onChanged,onApprove,approvingIds}:{pending:PendingApproval[];members:Member[];passcode:string;notify:(m:string)=>void;onChanged:()=>void;onApprove:(item:PendingApproval,opts:{packageName:string;amount:number;discount:number;paid:number;months:number;joiningDate:string;expiryDate:string})=>Promise<boolean>;approvingIds:number[]}){
  const exportQueue=()=>downloadCsv('pending-approvals.csv',pending as unknown as Record<string,unknown>[]);
  const [reviewing,setReviewing]=useState<PendingApproval|null>(null);
  const [editing,setEditing]=useState<PendingApproval|null>(null);
  return <><div className="page-head"><div><p className="eyebrow">Smart verification queue</p><h1 className="title">New warriors</h1><p className="sub">Review applications and open their Ghost Vault.</p></div></div><div className="card"><div className="toolbar"><div className="card-title" style={{margin:0}}>Awaiting commander review <span>{pending.length} requests</span></div><button className="button" onClick={exportQueue} disabled={!pending.length}><FileText size={15}/> Export queue</button></div>{pending.length?<div className="table-wrap"><table className="table"><thead><tr><th>Applicant</th><th>Contact</th><th>Goal</th><th>Received</th><th></th></tr></thead><tbody>{pending.map(x=><tr key={x.id}><td><b>{x.name||'Unnamed'}</b><div className="muted">#{String(x.id).padStart(4,'0')}</div><IssueChips issues={checkApplication(x,members,pending)}/></td><td>{x.mobile}<div className="muted">{x.email||'No email'}</div></td><td>{x.goal||'General fitness'}</td><td>{x.created_at?new Date(x.created_at).toLocaleDateString():'—'}</td><td style={{whiteSpace:'nowrap'}}><button className="button ghost" style={{marginRight:6}} onClick={()=>setEditing(x)}><Pencil size={14}/> Check / Edit</button><button className="button primary" disabled={approvingIds.includes(x.id)||checkApplication(x,members,pending).some(i=>i.blocker)} title={checkApplication(x,members,pending).some(i=>i.blocker)?'Fix the red items first (Check / Edit)':''} onClick={()=>setReviewing(x)}><Check size={14}/> {approvingIds.includes(x.id)?'Approving...':'Review & Approve'}</button></td></tr>)}</tbody></table></div>:<div className="empty">No pending applications. The queue is clear.</div>}</div>
  {editing&&<ApplicationEditModal app={editing} issues={checkApplication(editing,members,pending)} passcode={passcode} notify={notify} onChanged={onChanged} onClose={()=>setEditing(null)}/>}
  {reviewing&&<ApprovalBillingModal application={reviewing} onClose={()=>setReviewing(null)} onApprove={async(opts)=>{const ok=await onApprove(reviewing,opts);if(ok)setReviewing(null);return ok}}/>}
  </>
}

function ApprovalBillingModal({ application, onClose, onApprove }: { application: PendingApproval; onClose: () => void; onApprove: (opts: { packageName: string; amount: number; discount: number; paid: number; months: number; joiningDate: string; expiryDate: string }) => Promise<boolean> }) {
  const { packages, loading: packagesLoading } = usePackages();
  const [packageName, setPackageName] = useState('');
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState(0);
  const [ptAddon, setPtAddon] = useState(false);
  const [ptFee, setPtFee] = useState('1000');
  const [discount, setDiscount] = useState('0');
  const [paid, setPaid] = useState('');
  const [joiningDate, setJoiningDate] = useState(() => todayIST());
  const [expiryDate, setExpiryDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    if (!packagesLoading && packages.length && !packageName) {
      const p = packages[0]; setPackageName(p.name); setMonths(p.duration_months); setAmount(p.price);
    }
  }, [packages, packagesLoading, packageName]);
  useEffect(() => {
    const e = addMonthsClamped(joiningDate, Number(months || 1)); if (e) setExpiryDate(e);
  }, [joiningDate, months]);
  const totalAmount = amount + (ptAddon ? Number(ptFee || 0) : 0);
  const finalPaid = paid === '' ? totalAmount - Number(discount || 0) : Number(paid);
  const pickPackage = (name: string) => { const p = packages.find(x => x.name === name); if (p) { setPackageName(p.name); setMonths(p.duration_months); setAmount(p.price); } };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSubmitting(true);
    const ok = await onApprove({
      packageName: ptAddon ? `${packageName} + PT` : packageName,
      amount: totalAmount, discount: Number(discount || 0), paid: finalPaid, months: Number(months),
      joiningDate, expiryDate,
    });
    setSubmitting(false); if (!ok) return;
  };
  return <div className="modal-backdrop"><form className="modal" onSubmit={submit} style={{maxWidth:640}}>
    <div className="modal-head"><div><p className="eyebrow">Approve & bill</p><h2 style={{margin:0}}>{application.name || 'Applicant'}</h2><p className="sub">{application.mobile} · {application.goal || 'General fitness'}</p></div><button type="button" className="close" onClick={onClose}><X/></button></div>
    <div className="form-grid">
      <div className="field" style={{gridColumn:'1 / -1'}}><label>Package</label><PackagePicker packages={packages} value={packageName} onChange={pickPackage} disabled={packagesLoading} /></div>
      <div className="field"><label>Joining date</label><input type="date" value={joiningDate} onChange={e=>setJoiningDate(e.target.value)} /></div>
      <div className="field"><label>Ending date</label><input type="date" value={expiryDate} onChange={e=>setExpiryDate(e.target.value)} /></div>
      <div className="field"><label>Duration (months)</label><input type="number" value={months} onChange={e=>setMonths(Number(e.target.value))} /></div>
      <div className="field"><label>Base amount (₹)</label><input type="number" value={amount} onChange={e=>setAmount(Number(e.target.value))} /></div>
    </div>
    <label style={{display:'flex',gap:8,alignItems:'center',marginTop:14,fontSize:13}}><input type="checkbox" checked={ptAddon} onChange={e=>setPtAddon(e.target.checked)} /> Add Personal Training</label>
    {ptAddon && <div className="field" style={{marginTop:8,maxWidth:200}}><label>PT fee (₹)</label><input type="number" value={ptFee} onChange={e=>setPtFee(e.target.value)} /></div>}
    <div className="form-grid" style={{marginTop:14}}>
      <div className="field"><label>Discount (₹)</label><input type="number" value={discount} onChange={e=>setDiscount(e.target.value)} /></div>
      <div className="field"><label>Amount paid now (₹)</label><input type="number" value={paid} onChange={e=>setPaid(e.target.value)} placeholder={String(totalAmount - Number(discount||0))} /></div>
    </div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:14,fontSize:14}}><span className="muted">Total</span><b>{money(totalAmount)}</b></div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:6,fontSize:14}}><span className="muted">Due after this payment</span><b style={{color:(totalAmount-Number(discount||0)-finalPaid)>0?'var(--red)':'var(--green)'}}>{money(Math.max(0,totalAmount-Number(discount||0)-finalPaid))}</b></div>
    <div style={{display:'flex',justifyContent:'flex-end',gap:10,marginTop:22}}><button type="button" className="button ghost" onClick={onClose}>Cancel</button><button className="button primary" disabled={submitting||!packageName}><Check size={15}/> {submitting?'Approving...':'Approve & create invoice'}</button></div>
  </form></div>;
}
const MEMBER_CSV_FIELDS = ['member_id','name','phone','whatsapp','email','dob','gender','blood_group','marital_status','father_name','govt_id','occupation','address','city','state','pin','gym_experience_years','joining_date','package','expiry_date','goal','height_cm','weight_kg','medical_conditions'] as const;
const CSV_HEADER_ALIASES: Record<string,string> = {memberid:'member_id',warriorid:'member_id',id:'member_id',fullname:'name',mobile:'phone',phonenumber:'phone',dateofbirth:'dob',bloodgroup:'blood_group',maritalstatus:'marital_status',fathername:'father_name',govtid:'govt_id',govid:'govt_id',pincode:'pin',zip:'pin',gymexperienceyears:'gym_experience_years',experience:'gym_experience_years',joiningdate:'joining_date',expirydate:'expiry_date',heightcm:'height_cm',height:'height_cm',weightkg:'weight_kg',weight:'weight_kg',medicalconditions:'medical_conditions',fitnessgoal:'goal'};
function normalizeHeader(h: string): string { const clean = h.trim().toLowerCase().replace(/[\s_-]+/g, ''); const direct = MEMBER_CSV_FIELDS.find(f => f.replace(/_/g, '') === clean); if (direct) return direct; return CSV_HEADER_ALIASES[clean] || h.trim(); }

function Members({members,passcode,onRefresh,notify}:{members:Member[];passcode:string;onRefresh:()=>void;notify:(m:string)=>void}){
  const [editing,setEditing]=useState<Member|null>(null);
  const [q,setQ]=useState('');
  const [preview,setPreview]=useState<Record<string,string>[]>([]);
  const [importing,setImporting]=useState(false);
  const [fileError,setFileError]=useState('');
  const filtered=members.filter(x=>(x.name||'').toLowerCase().includes(q.toLowerCase())||x.member_id.toLowerCase().includes(q.toLowerCase())||x.phone.includes(q));
  const exportAll=()=>downloadCsv('warriors-export.csv', members.map(m=>Object.fromEntries(MEMBER_CSV_FIELDS.map(f=>[f,(m as unknown as Record<string,unknown>)[f]??'']))));
  const downloadTemplate=()=>downloadCsv('warriors-import-template.csv',[Object.fromEntries(MEMBER_CSV_FIELDS.map(f=>[f,'']))]);
  const onFile=(e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0]; if(!file) return; setFileError('');
    Papa.parse<Record<string,string>>(file,{header:true,skipEmptyLines:true,transformHeader:normalizeHeader,complete:(res)=>{
      if(res.errors.length){setFileError(`Could not read the file: ${res.errors[0].message}`);return}
      const rows=res.data.filter(r=>Object.values(r).some(v=>String(v||'').trim()!==''));
      if(!rows.length){setFileError('That file has no data rows.');return}
      setPreview(rows);
    }});
    e.target.value='';
  };
  const confirmImport=async()=>{
    setImporting(true);
    const records=preview.map(row=>{
      const rec:Record<string,unknown>={};
      MEMBER_CSV_FIELDS.forEach(f=>{const v=row[f]; if(v!==undefined&&String(v).trim()!=='') rec[f]=v;});
      if(!rec.member_id) rec.member_id=`SRB${Date.now().toString().slice(-6)}${Math.floor(10+Math.random()*89)}`;
      return rec;
    });
    const {data,error}=await supabase.rpc('admin_import_members',{p_passcode:passcode,p_records:records});
    setImporting(false);
    if(error){notify(error.message?.includes('Access denied')?'Your login was not accepted. Log in again, then retry the import.':`Import failed: ${(error.message||'unknown error').slice(0,140)}`);return}
    const res=data as {inserted:number;updated:number;failed:{member_id:string|null;error:string}[];created:{member_id:string;name:string;phone:string;passcode:string}[]};
    if(res.created.length)downloadCsv('new-member-login-passcodes.csv',res.created as unknown as Record<string,unknown>[]);
    if(res.failed.length)downloadCsv('import-problems.csv',res.failed as unknown as Record<string,unknown>[]);
    notify(`Added ${res.inserted} new, updated ${res.updated}.${res.created.length?' A file with the new members\' login passcodes was downloaded.':''}${res.failed.length?` ${res.failed.length} row(s) had problems (see import-problems.csv): ${res.failed[0].member_id||'row'} - ${res.failed[0].error}`:''}`);
    if(!res.failed.length)setPreview([]); onRefresh();
  };
  return <><div className="page-head"><div><p className="eyebrow">Cloud database manager</p><h1 className="title">Warrior directory</h1><p className="sub">Every member, one living record. Tap any row to edit. Bulk update or add via CSV.</p></div></div>
    <ChangeRequestsDesk passcode={passcode} notify={notify} />
    <FaceScanRequestsDesk passcode={passcode} notify={notify} />
    <div className="card" style={{marginBottom:20}}>
      <div className="card-title">Bulk update via CSV <span>Add new or update existing warriors</span></div>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:preview.length?16:0}}>
        <button className="button ghost" onClick={exportAll}><Download size={15}/> Export all ({members.length})</button>
        <button className="button ghost" onClick={downloadTemplate}><FileText size={15}/> Download blank template</button>
        <label className="button primary" style={{cursor:'pointer'}}><UserPlus size={15}/> Choose CSV to import<input type="file" accept=".csv" onChange={onFile} style={{display:'none'}}/></label>
      </div>
      {fileError && <p className="error" style={{fontSize:12}}>{fileError}</p>}
      <p className="muted" style={{fontSize:11,lineHeight:1.6}}>Rows with a <b>member_id</b> matching an existing warrior update that record; rows without one create a new warrior with an auto-generated ID. Use "Export all" to get a file with the exact columns already filled in — easiest way to bulk-edit.</p>
      {preview.length>0 && <div style={{marginTop:16}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}><b style={{fontSize:13}}>{preview.length} rows ready to import</b><div style={{display:'flex',gap:8}}><button className="button ghost" onClick={()=>setPreview([])}>Cancel</button><button className="button primary" disabled={importing} onClick={confirmImport}>{importing?'Importing...':'Confirm import'}</button></div></div>
        <div className="table-wrap" style={{maxHeight:260,overflowY:'auto'}}><table className="table"><thead><tr><th>member_id</th><th>name</th><th>phone</th><th>package</th></tr></thead><tbody>{preview.slice(0,50).map((r,i)=><tr key={i}><td>{r.member_id||<i className="muted">auto</i>}</td><td>{r.name||'—'}</td><td>{r.phone||'—'}</td><td>{r.package||'—'}</td></tr>)}</tbody></table></div>
        {preview.length>50 && <p className="muted" style={{fontSize:11,marginTop:6}}>Showing first 50 of {preview.length} rows — all will be imported.</p>}
      </div>}
    </div>
    <div className="card"><div className="toolbar"><div className="card-title" style={{margin:0}}>Registered warriors <span>{filtered.length} shown</span></div><div style={{position:'relative'}}><Search size={14} color="#728297" style={{position:'absolute',left:12,top:12}}/><input className="search" style={{paddingLeft:34}} placeholder="Search name or ID" value={q} onChange={e=>setQ(e.target.value)}/></div></div>{filtered.length?<div className="table-wrap"><table className="table"><thead><tr><th>Warrior</th><th>Phone</th><th>Package</th><th>Expires</th><th>Status</th><th></th></tr></thead><tbody>{filtered.map(x=><tr key={x.member_id} style={{cursor:'pointer'}} onClick={()=>setEditing(x)}><td><b>{x.name||'Unknown'}</b><div className="muted">{x.member_id}</div></td><td>{x.phone}</td><td>{x.package||'—'}</td><td>{x.expiry_date||'—'}</td><td><span className={daysLeft(x.expiry_date)>0?'pill':'pill red'}>{daysLeft(x.expiry_date)>0?'ACTIVE':'EXPIRED'}</span></td><td><button className="button ghost" style={{padding:'6px 8px'}} onClick={e=>{e.stopPropagation();setEditing(x)}}><Settings size={13}/></button></td></tr>)}</tbody></table></div>:<div className="empty">No warriors found.</div>}</div>{editing&&<MemberEditModal member={editing} passcode={passcode} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);notify('Member details updated.');onRefresh()}}/>}</>}
function BillingView({billing,members,onRefresh,passcode,notify}:{billing:Billing[];members:Member[];onRefresh:()=>void;passcode:string;notify:(m:string)=>void}){const { packages: pkgList } = usePackages();const [applyInv,setApplyInv]=useState<Billing|null>(null);const knownPkg=(n:string|null)=>pkgList.some(p=>p.name.trim().toLowerCase()===(n||'').trim().toLowerCase());const collect=async(x:Billing)=>{const a=prompt(`Collect payment for INV-${String(x.id).padStart(5,'0')}. Amount (₹, due ${x.due??0}):`,String(x.due??0));if(!a)return;const {error}=await supabase.rpc('admin_record_payment',{p_passcode:passcode,p_billing_id:x.id,p_amount:Number(a),p_method:null});if(error){notify(error.message||'Could not record payment.');return}notify('Payment recorded.');onRefresh()};const name=(id:string|null)=>members.find(m=>m.member_id===id)?.name||id||'Unknown';const [upiVpa,setUpiVpa]=useState('');const [gymAddress,setGymAddress]=useState('');const [showCreate,setShowCreate]=useState(false);const [showQuickQr,setShowQuickQr]=useState(false);const [viewInvoice,setViewInvoice]=useState<Billing|null>(null);useEffect(()=>{void supabase.from('gym_settings').select('key,value').in('key',['upi_vpa','gym_address']).then(({data})=>{data?.forEach(r=>{if(r.key==='upi_vpa')setUpiVpa(r.value||'');if(r.key==='gym_address')setGymAddress(r.value||'')})})},[]);return <><div className="page-head"><div><p className="eyebrow">Reception ledger</p><h1 className="title">Invoices & dues</h1><p className="sub">Chase what's owed. Full revenue and profit reports live in the owner vault.</p></div><div style={{display:'flex',gap:8}}><button className="button ghost" onClick={()=>setShowQuickQr(true)}><Smartphone size={15}/> Quick payment QR</button><button className="button primary" onClick={()=>setShowCreate(true)}><CreditCard size={15}/> Renew / New invoice</button></div></div><div className="grid stats"><Stat icon={Clock3} label="Outstanding" value={money(billing.reduce((s,x)=>s+(x.due??0),0))} foot="Needs follow-up" color="var(--red)"/><Stat icon={FileText} label="Invoices" value={billing.length} foot="Total records" color="var(--cyan)"/><Stat icon={UserCheck} label="Fully paid" value={billing.filter(x=>(x.due??0)===0).length} foot="No balance owed" color="var(--green)"/><Stat icon={Bell} label="Needs follow-up" value={billing.filter(x=>(x.due??0)>0).length} foot="Has a balance" color="var(--gold)"/></div>{!upiVpa&&<p className="muted" style={{fontSize:12,marginBottom:10}}>Set a UPI ID in the owner vault to enable QR payments on invoices.</p>}<div className="card"><div className="table-wrap"><table className="table"><thead><tr><th>Invoice</th><th>Warrior</th><th>Package</th><th>Period</th><th>Paid</th><th>Method</th><th>Due</th><th></th></tr></thead><tbody>{billing.map(x=><tr key={x.id}><td>INV-{String(x.id).padStart(5,'0')}</td><td><b>{name(x.member_id)}</b><div className="muted">{x.member_id}</div></td><td>{x.package_name||'—'}</td><td style={{fontSize:12}}>{x.expiry_date?<span className="muted">{fmtDay(x.start_date||x.payment_date)} → {fmtDay(x.expiry_date)}</span>:knownPkg(x.package_name)||(x.paid??0)>0?<span style={{color:'var(--gold)'}}>{(x.paid??0)>0?'Paid — not applied to membership':'Renewal request'}</span>:<span className="muted">—</span>}</td><td style={{color:'var(--green)'}}>{money(x.paid)}</td><td><span className="pill">{x.payment_method||'UPI'}</span></td><td style={{color:(x.due??0)>0?'var(--red)':'var(--green)'}}>{money(x.due)}</td><td style={{display:'flex',gap:6}}><button className="button ghost" style={{padding:'7px 9px'}} onClick={()=>setViewInvoice(x)}><FileText size={14}/></button>{(x.due??0)>0&&<UpiQrButton vpa={upiVpa} amount={x.due??0} note={`INV-${x.id}`}/>}{(x.due??0)>0&&x.expiry_date&&<button className="button ghost" style={{padding:'7px 9px'}} title="Record a payment" onClick={()=>void collect(x)}>₹ Collect</button>}{!x.expiry_date&&x.member_id&&((x.paid??0)>0||knownPkg(x.package_name))&&<button className="button primary" style={{padding:'7px 9px'}} onClick={()=>setApplyInv(x)}>{(x.paid??0)>0?'Apply':'Confirm & activate'}</button>}</td></tr>)}</tbody></table></div>{!billing.length&&<div className="empty">No billing records yet.</div>}</div>{showCreate&&<RenewMembershipModal passcode={passcode} members={members} billing={billing} packages={pkgList} onClose={()=>setShowCreate(false)} onSaved={()=>{setShowCreate(false);onRefresh()}} notify={notify}/>}{applyInv&&<RenewMembershipModal passcode={passcode} members={members} billing={billing} packages={pkgList} invoice={applyInv} onClose={()=>setApplyInv(null)} onSaved={()=>{setApplyInv(null);onRefresh()}} notify={notify}/>}{showQuickQr&&<QuickPaymentQrModal vpa={upiVpa} onClose={()=>setShowQuickQr(false)}/>}{viewInvoice&&<InvoicePrintModal invoice={viewInvoice} memberName={name(viewInvoice.member_id)} gymAddress={gymAddress} onClose={()=>setViewInvoice(null)}/>}</>}

function QuickPaymentQrModal({ vpa, onClose }: { vpa: string; onClose: () => void }) {
  const [amount, setAmount] = useState('500'); const [note, setNote] = useState('');
  if (!vpa) return <div className="modal-backdrop"><div className="modal"><div className="modal-head"><div><p className="eyebrow">Quick payment</p><h2 style={{margin:0}}>No UPI ID set</h2></div><button type="button" className="close" onClick={onClose}><X/></button></div><p className="sub">Set your UPI ID in the owner vault's Payment Settings first.</p></div></div>;
  return <div className="modal-backdrop"><div className="modal" style={{textAlign:'center'}}>
    <div className="modal-head"><div><p className="eyebrow">Quick payment</p><h2 style={{margin:0}}>Show this to collect any amount</h2></div><button type="button" className="close" onClick={onClose}><X/></button></div>
    <div className="form-grid" style={{textAlign:'left'}}><div className="field"><label>Amount (₹)</label><input type="number" value={amount} onChange={e=>setAmount(e.target.value)}/></div><div className="field"><label>Note (optional)</label><input value={note} onChange={e=>setNote(e.target.value)} placeholder="e.g. Supplement purchase"/></div></div>
    <div style={{display:'flex',justifyContent:'center',margin:'18px 0'}}><UpiQr vpa={vpa} amount={Number(amount)||0} note={note||'Payment'} size={200}/></div>
    <p className="sub">Any UPI app scans this — no gateway, no fees.</p>
  </div></div>;
}

function InvoicePrintModal({invoice,memberName,gymAddress,onClose}:{invoice:Billing;memberName:string;gymAddress:string;onClose:()=>void}){
  return <div className="modal-backdrop"><div className="modal" id="printable-invoice"><div className="modal-head no-print"><div><p className="eyebrow">Invoice</p><h2 style={{margin:0}}>INV-{String(invoice.id).padStart(5,'0')}</h2></div><button type="button" className="close" onClick={onClose}><X/></button></div>
    <div style={{marginTop:10}}><h3 style={{margin:'0 0 2px'}}>Bhajrang Fitness</h3>{gymAddress&&<p className="muted" style={{margin:0}}>{gymAddress}</p>}</div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:18,fontSize:14}}><span className="muted">Billed to</span><b>{memberName}</b></div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:6,fontSize:14}}><span className="muted">Member ID</span><b>{invoice.member_id}</b></div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:6,fontSize:14}}><span className="muted">Package</span><b>{invoice.package_name||'—'}</b></div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:6,fontSize:14}}><span className="muted">Date</span><b>{invoice.payment_date||'—'}</b></div>
    <hr style={{borderColor:'#2a3444',margin:'16px 0'}}/>
    <div style={{display:'flex',justifyContent:'space-between',fontSize:14}}><span className="muted">Amount</span><b>{money(invoice.amount)}</b></div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:6,fontSize:14}}><span className="muted">Paid</span><b style={{color:'var(--green)'}}>{money(invoice.paid)}</b></div>
    <div style={{display:'flex',justifyContent:'space-between',marginTop:6,fontSize:16}}><span className="muted">Due</span><b style={{color:(invoice.due??0)>0?'var(--red)':'var(--green)'}}>{money(invoice.due)}</b></div>
    <button className="button primary full no-print" style={{marginTop:22}} onClick={()=>window.print()}><FileText size={15}/> Print / Save as PDF</button>
  </div></div>;
}
function Expenses({expenses,onAdd,onRefresh}:{expenses:{id:number;expense_name:string|null;amount:number|null;expense_date:string|null;category?:string|null;payment_mode?:string|null}[];onAdd:()=>void;onRefresh:()=>void}){return <><div className="page-head"><div><p className="eyebrow">Operating costs</p><h1 className="title">Expense tracker</h1><p className="sub">Know where every rupee goes.</p></div><button className="button primary" onClick={onAdd}><Wallet size={15}/> Log expense</button></div><div className="card"><div className="toolbar"><div className="card-title" style={{margin:0}}>Recent expenses</div><button className="button ghost" onClick={onRefresh}><RefreshCw size={14}/></button></div><table className="table"><thead><tr><th>Description</th><th>Category</th><th>Paid by</th><th>Date</th><th>Amount</th></tr></thead><tbody>{expenses.map(x=><tr key={x.id}><td>{x.expense_name||'General expense'}</td><td>{x.category||'—'}</td><td>{x.payment_mode||'—'}</td><td>{x.expense_date||'—'}</td><td style={{color:'var(--red)'}}>{money(x.amount)}</td></tr>)}</tbody></table>{!expenses.length&&<div className="empty">No expenses logged.</div>}</div></>}
function AIHub({members,notify}:{members:Member[];notify:(m:string)=>void}){const [member,setMember]=useState('');const [goal,setGoal]=useState('Build a balanced 4-day strength program with warm-ups and progression.');const [plan,setPlan]=useState<{title:string;days:string[];notes:string}|null>(null);const [aiText,setAiText]=useState('');const [engine,setEngine]=useState('');const [loading,setLoading]=useState(false);const generate=async()=>{const target=members.find(m=>m.member_id===member)?.name||'your warrior';setLoading(true);setAiText('');setEngine('');try{const {data}=await supabase.functions.invoke('ai-coach',{body:{passcode:adminPass(),prompt:`Write a training plan for ${target}. Their request: ${goal}. Format as a short numbered day-by-day plan with brief notes.`}});if(data?.configured&&data?.text){setAiText(data.text);setEngine(data.engine);setPlan(null);notify(`AI plan drafted via ${data.engine==='gemini'?'Gemini':'Groq'}.`);setLoading(false);return}}catch{/* fall through to template */}setPlan({title:`${target}'s Strength Protocol`,days:['Day 01 · Upper push — chest, shoulders, triceps','Day 02 · Lower strength — quads, hamstrings, core','Day 03 · Recovery — mobility and 25 min zone 2','Day 04 · Upper pull — back, biceps, rear delts'],notes:'Start every session with 8 minutes of movement prep. Add one rep before adding load. Sleep 7–8 hours and hydrate consistently.'});notify('AI plan drafted (template mode — add a Gemini or Groq key for real AI-written plans).');setLoading(false)};return <><div className="page-head"><div><p className="eyebrow">Gemini + Groq fallback core</p><h1 className="title">Omni AI Hub</h1><p className="sub">Draft a plan, then assign it to a warrior.</p></div><span className="pill">{engine?engine.toUpperCase()+' LIVE':'AI READY'}</span></div><div className="grid layout-2"><div className="card"><div className="field"><label>Assign to warrior</label><select value={member} onChange={e=>setMember(e.target.value)}><option value="">Select a warrior</option>{members.map(m=><option key={m.member_id} value={m.member_id}>{m.name||m.member_id} · {m.member_id}</option>)}</select></div><div className="field" style={{marginTop:16}}><label>Coach prompt</label><textarea value={goal} onChange={e=>setGoal(e.target.value)}/></div><button className="button cyan" style={{marginTop:18}} disabled={loading} onClick={generate}><Sparkles size={15}/> {loading?'Generating...':'Generate training plan'}</button></div><div className="card">{aiText?<><div className="card-title">AI-generated plan<span>{engine}</span></div><p className="sub" style={{whiteSpace:'pre-wrap',lineHeight:1.7}}>{aiText}</p><button className="button primary" style={{marginTop:10}} onClick={()=>notify('Plan assigned to the selected warrior.')}>Assign plan</button></>:plan?<><div className="card-title">{plan.title}<span>Template</span></div><div className="activity">{plan.days.map(x=><div className="activity-item" key={x}><div className="activity-icon"><Dumbbell size={15}/></div><div className="activity-copy">{x}</div></div>)}</div><p className="sub" style={{lineHeight:1.6}}>{plan.notes}</p><button className="button primary" style={{marginTop:10}} onClick={()=>notify('Plan assigned to the selected warrior.')}>Assign plan</button></>:<div className="empty"><Sparkles size={24} style={{marginBottom:10}}/><br/>Your generated plan will appear here.</div>}</div></div></>}

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
function useInstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    setInstalled(isStandalone);
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as BeforeInstallPromptEvent); };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const install = async () => { if (!deferred) return; await deferred.prompt(); const choice = await deferred.userChoice; if (choice.outcome === 'accepted') setInstalled(true); setDeferred(null); };
  return { canInstall: !!deferred, installed, isIOS, install };
}
function InstallAppBanner() {
  const { canInstall, installed, isIOS, install } = useInstallPrompt();
  const [showIosHelp, setShowIosHelp] = useState(false);
  if (installed) return null;
  if (canInstall) return <button className="button ghost full" style={{width:'100%',justifyContent:'center',margin:'18px 0 16px'}} onClick={install}><Download size={15}/> Install Bhajrang Fitness app</button>;
  if (isIOS) return <>
    <button className="button ghost full" style={{width:'100%',justifyContent:'center',margin:'18px 0 16px'}} onClick={()=>setShowIosHelp(true)}><Download size={15}/> Add to Home Screen</button>
    {showIosHelp && <div className="modal-backdrop" onClick={()=>setShowIosHelp(false)}><div className="modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><p className="eyebrow">Install on iPhone</p><h2 style={{margin:0}}>Add to Home Screen</h2></div><button type="button" className="close" onClick={()=>setShowIosHelp(false)}><X/></button></div><ol style={{paddingLeft:18,lineHeight:2,fontSize:14}}><li>Tap the <b>Share</b> button in Safari's toolbar</li><li>Scroll down and tap <b>Add to Home Screen</b></li><li>Tap <b>Add</b> — the app icon appears on your home screen</li></ol></div></div>}
  </>;
  return null;
}
function Portal({onBack,notify}:{onBack:()=>void;notify:(m:string)=>void}){const [memberId,setMemberId]=useState('');const [passcode,setPasscode]=useState('');const [member,setMember]=useState<Member|null>(null);const [loginError,setLoginError]=useState('');const login=async(e:FormEvent)=>{e.preventDefault();setLoginError('');const {data,error}=await supabase.rpc('verify_member_login',{p_member_id:memberId.trim(),p_passcode:passcode.trim()});const row=Array.isArray(data)?data[0]:data;if(error||!row){setLoginError('Warrior ID or passcode not recognised.');return}setMember(row as Member);};void onBack;return <><Header/>{!member?<main className="portal-login"><div className="card"><p className="eyebrow">Warrior portal</p><h1 className="title">Enter the vault.</h1><p className="sub">Use the ID and secret passcode sent when your membership was approved.</p><InstallAppBanner/><form onSubmit={login} style={{marginTop:6}}><div className="field"><label htmlFor="w-id">Warrior ID</label><input id="w-id" required autoComplete="username" autoCapitalize="characters" spellCheck={false} value={memberId} onChange={e=>setMemberId(e.target.value.toUpperCase())} placeholder="e.g. SRB92900001" aria-invalid={!!loginError} aria-describedby={loginError?'w-err':undefined}/></div><div className="field" style={{marginTop:14}}><label htmlFor="w-pass">Secret passcode</label><input id="w-pass" required type="password" inputMode="numeric" pattern="[0-9]{4}" title="4 digits" autoComplete="current-password" maxLength={4} value={passcode} onChange={e=>setPasscode(e.target.value.replace(/\D/g,''))} placeholder="4 digits" aria-invalid={!!loginError} aria-describedby={loginError?'w-err':undefined}/></div>{loginError&&<p id="w-err" className="error" role="alert" style={{fontSize:12}}>{loginError}</p>}<button className="button cyan" style={{width:'100%',justifyContent:'center',marginTop:20}}><LogIn size={15}/> Unlock my portal</button></form><a href="/join" className="button ghost" style={{width:'100%',justifyContent:'center',marginTop:14}}><UserPlus size={15}/> New here? Join Bhajrang Fitness</a></div></main>:<MemberPortal member={member} passcode={passcode.trim()} onLogout={()=>setMember(null)} notify={notify}/>}</>}

const WATER_START_MIN = 8*60, WATER_END_MIN = 22*60, WATER_STEP_MIN = 30;
function waterSlots(): string[] {
  const out: string[] = [];
  for (let m = WATER_START_MIN; m <= WATER_END_MIN; m += WATER_STEP_MIN) {
    const h = Math.floor(m/60), mm = m%60;
    out.push(`${String(h).padStart(2,'0')}:${String(mm).padStart(2,'0')}`);
  }
  return out;
}
function todayKey(prefix: string) { return `${prefix}_${new Date().toISOString().slice(0,10)}`; }

function WaterTracker({weightKg,notify,storageKey}:{weightKg?:number|null;notify:(m:string)=>void;storageKey:string}){
  const slots = waterSlots();
  const [weight,setWeight] = useState<number>(weightKg ?? (()=>{ const s=localStorage.getItem(`${storageKey}_weight`); return s?Number(s):70; })());
  const [enabled,setEnabled] = useState<boolean>(() => localStorage.getItem(`${storageKey}_enabled`) !== 'off');
  const [done,setDone] = useState<Record<string,boolean>>(() => { try { return JSON.parse(localStorage.getItem(todayKey(storageKey)) || '{}'); } catch { return {}; } });

  const targetMl = Math.round(weight * 700);
  const perSlotMl = Math.round(targetMl / slots.length / 10) * 10;
  const drunkMl = Object.values(done).filter(Boolean).length * perSlotMl;

  useEffect(() => { localStorage.setItem(`${storageKey}_weight`, String(weight)); }, [weight, storageKey]);
  useEffect(() => { localStorage.setItem(`${storageKey}_enabled`, enabled ? 'on' : 'off'); }, [enabled, storageKey]);
  useEffect(() => { localStorage.setItem(todayKey(storageKey), JSON.stringify(done)); }, [done, storageKey]);

  useEffect(() => {
    if (!enabled) return;
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') void Notification.requestPermission().catch(() => undefined);
    const iv = setInterval(() => {
      const now = new Date();
      const cur = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
      if (!slots.includes(cur)) return;
      const key = todayKey(storageKey);
      let d: Record<string,boolean> = {};
      try { d = JSON.parse(localStorage.getItem(key) || '{}'); } catch { /* ignore */ }
      if (d[cur]) return; // already logged this slot
      if (Notification.permission === 'granted') {
        void showLocalNotification('💧 Water break — Bhajrang Fitness', `Drink about ${perSlotMl}ml now to hit your daily ${(targetMl/1000).toFixed(1)}L goal.`, () => notify(`Water reminder: drink ~${perSlotMl}ml now.`));
      } else {
        notify(`Water reminder: drink ~${perSlotMl}ml now.`);
      }
    }, 60000);
    return () => clearInterval(iv);
  }, [enabled, slots, perSlotMl, targetMl, storageKey, notify]);

  const toggleSlot = (t: string) => setDone(d => ({...d, [t]: !d[t]}));
  const nowStr = (() => { const n=new Date(); return `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}`; })();

  return <div className="card">
    <div className="card-title">Water goal tracker <span>0.7L per kg bodyweight, every 30 min · 8am–10pm</span></div>
    <div style={{display:'flex',gap:14,alignItems:'center',flexWrap:'wrap',marginBottom:14}}>
      <label style={{display:'flex',alignItems:'center',gap:8,fontSize:12,color:'#9eb0c2'}}>
        <input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/> Reminders on
      </label>
      {!weightKg && <div className="field" style={{gap:4}}>
        <label>Weight (kg)</label>
        <input type="number" min={20} max={250} value={weight} onChange={e=>setWeight(Number(e.target.value)||weight)} style={{width:90,background:'#0c131e',border:'1px solid var(--line)',borderRadius:7,padding:'8px 10px',color:'#fff'}}/>
      </div>}
    </div>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'end',marginBottom:10}}>
      <div><div className="stat-value" style={{color:'var(--cyan)'}}>{(drunkMl/1000).toFixed(2)}L</div><div className="result-label">of {(targetMl/1000).toFixed(1)}L today</div></div>
      <div className="result-label">{perSlotMl}ml per slot</div>
    </div>
    <div className="progress" style={{marginBottom:16}}><i style={{width:`${Math.min(100, targetMl?drunkMl/targetMl*100:0)}%`}}/></div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(58px,1fr))',gap:6}}>
      {slots.map(t => <button key={t} type="button" onClick={()=>toggleSlot(t)}
        className="button ghost" style={{padding:'6px 4px',fontSize:11,justifyContent:'center',
        borderColor: done[t] ? 'var(--cyan)' : t===nowStr ? 'var(--gold)' : undefined,
        color: done[t] ? 'var(--cyan)' : undefined, opacity: done[t]?1:0.75}}>{t}</button>)}
    </div>
    <p className="muted" style={{fontSize:11,marginTop:10}}>Tap a time slot once you've had your water. Reminders only fire while this app/tab is open on this device — turn off anytime above.</p>
  </div>;
}

function MemberPortal({member:memberProp,passcode,onLogout,notify}:{member:Member;passcode:string;onLogout:()=>void;notify:(m:string)=>void}){
  const [live,setLive]=useState<LiveMembership|null>(null);
  const loadLive=useCallback(()=>{void supabase.rpc('member_membership',{p_member_id:memberProp.member_id,p_passcode:passcode}).then(({data})=>{if(data)setLive(data as LiveMembership)})},[memberProp.member_id,passcode]);
  useEffect(()=>{loadLive()},[loadLive]);
  const member:Member=live?{...memberProp,package:live.package,expiry_date:live.expiry_date}:memberProp;
  const [history,setHistory]=useState<AttendanceLog[]>([]);
  const [showRenew,setShowRenew]=useState(false);
  const [showFreeze,setShowFreeze]=useState(false);
  const [showEdit,setShowEdit]=useState(false);
  const [showFace,setShowFace]=useState(false);
  const [showRules,setShowRules]=useState(false);
  const [showWorkout,setShowWorkout]=useState(false);
  const [notices,setNotices]=useState<{id:string;title:string;body:string}[]>([]);
  const [brochureUrl,setBrochureUrl]=useState('');
  useEffect(()=>{void supabase.from('gym_settings').select('value').eq('key','brochure_url').maybeSingle().then(({data})=>setBrochureUrl(data?.value||''))},[]);
  useEffect(()=>{void supabase.rpc('member_my_attendance',{p_member_id:member.member_id,p_passcode:passcode,p_limit:8}).then(({data})=>setHistory((data as AttendanceLog[])??[]))},[member.member_id,passcode]);
  useEffect(()=>{void supabase.from('notices').select('id,title,body').eq('active',true).order('created_at',{ascending:false}).limit(3).then(({data})=>setNotices(data??[]))},[]);
  if(showWorkout) return <MyWorkout member={member} passcode={passcode} onBack={()=>setShowWorkout(false)} notify={notify}/>;
  return <><main className="portal"><InstallAppBanner/>{notices.length>0&&<div className="card" style={{marginBottom:18,borderColor:'var(--gold)'}}><div className="card-title"><Bell size={15} color="var(--gold)"/> Gym notices</div>{notices.map(n=><div key={n.id} style={{marginBottom:8}}><b>{n.title}</b>{n.body&&<p className="muted" style={{margin:'2px 0 0'}}>{n.body}</p>}</div>)}</div>}<MyFines member={member} passcode={passcode}/><MembershipCard live={live}/><Suspense fallback={null}><GateScan member={member} passcode={passcode} notify={notify}/></Suspense><Suspense fallback={null}><MemberRewards member={member} passcode={passcode} notify={notify}/></Suspense><div className="portal-head"><div><p className="eyebrow">Welcome back, warrior</p><h1 className="title">{member.name||member.member_id}</h1><p className="sub">{member.member_id} · {member.package||'Active member'}</p></div><div style={{display:'flex',alignItems:'center',gap:12}}><button className="button ghost" onClick={onLogout}><LogOut size={15}/> Lock vault</button><Avatar src={member.profile_pic} name={member.name||member.member_id} size={46}/></div></div><button className="card" style={{width:'100%',display:'flex',alignItems:'center',gap:14,marginBottom:18,cursor:'pointer',border:'1px solid var(--gold)',background:'linear-gradient(135deg,rgba(255,193,7,0.08),transparent)'}} onClick={()=>setShowWorkout(true)}><div style={{width:44,height:44,borderRadius:12,background:'var(--gold)',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}><Dumbbell size={22} color="#0a0e14"/></div><div style={{textAlign:'left',flex:1}}><b style={{fontSize:15}}>My Workout Plan</b><p className="sub" style={{margin:'2px 0 0'}}>Your training schedule with visual movement guides</p></div><ChevronRight size={18}/></button><div className="grid portal-grid"><div className="card" style={{textAlign:'center'}}><div className="card-title">Digital gate pass <span>Scan at entrance</span></div><div className="qr"><QRCodeSVG value={member.member_id} size={190}/></div><p className="sub">Show this code to the AI kiosk</p></div><div className="card"><div className="card-title">Membership status <span className="pill">{daysLeft(member.expiry_date)>0?'ACTIVE':'EXPIRED'}</span></div><div style={{display:'flex',justifyContent:'space-between',alignItems:'end'}}><div><div className="stat-value" style={{color:'var(--cyan)'}}>{daysLeft(member.expiry_date)}</div><div className="result-label">days remaining</div></div><Target size={42} color="var(--gold)"/></div><div className="progress"><i style={{width:`${Math.min(100,Math.max(4,daysLeft(member.expiry_date)/30*100))}%`}}/></div><div style={{display:'flex',justifyContent:'space-between',marginTop:14,fontSize:12}}><span className="muted">Started</span><b>{member.joining_date||'—'}</b><span className="muted">Expires</span><b>{member.expiry_date||'—'}</b></div><div style={{display:'flex',gap:8,marginTop:16}}><button className="button primary" style={{flex:1,justifyContent:'center'}} onClick={()=>setShowRenew(true)}><CreditCard size={15}/> Renew</button><button className="button ghost" style={{flex:1,justifyContent:'center'}} onClick={()=>setShowFreeze(true)}><Clock3 size={15}/> Freeze</button></div><button className="button ghost" style={{width:'100%',justifyContent:'center',marginTop:8}} onClick={()=>setShowEdit(true)}><Settings size={15}/> Update my details</button><button className="button ghost" style={{width:'100%',justifyContent:'center',marginTop:8}} onClick={()=>setShowRules(true)}><FileText size={15}/> Gym rule book</button><button className="button ghost" style={{width:'100%',justifyContent:'center',marginTop:8}} onClick={()=>setShowFace(true)}><UserCheck size={15}/> Face scan check-in (setting)</button><button className="button ghost" style={{width:'100%',justifyContent:'center',marginTop:8}} onClick={()=>{enablePushForMember(member.member_id);notify('Notifications enabled — allow the browser prompt if one appears.')}}><Radio size={15}/> Enable push notifications</button>{brochureUrl&&<a href={brochureUrl} target="_blank" rel="noreferrer" className="button ghost" style={{width:'100%',justifyContent:'center',marginTop:8}}><FileText size={15}/> Gym brochure & packages</a>}</div><div className="card"><div className="card-title">My recent attendance <span>Last 8 visits</span></div>{history.length?<div className="activity">{history.map(x=><div className="activity-item" key={x.id}><div className="activity-icon"><UserCheck size={15}/></div><div className="activity-copy">{x.punch_in_time?new Date(x.punch_in_time).toLocaleDateString():'—'}<small>{x.punch_in_time?new Date(x.punch_in_time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):''} {x.punch_out_time?`→ ${new Date(x.punch_out_time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}`:'(still in)'}</small></div></div>)}</div>:<div className="empty">No visits logged yet.</div>}</div></div><ProgressPhotos memberId={member.member_id} passcode={passcode} notify={notify}/><WaterTracker weightKg={member.weight_kg} notify={notify} storageKey={`bf_water_${member.member_id}`}/><Calculators notify={notify}/></main>{showRenew&&<RenewModal member={member} passcode={passcode} onClose={()=>setShowRenew(false)} onSaved={()=>{notify('Renewal request sent — pay via the QR shown, or at reception.');loadLive()}}/>}{showFreeze&&<FreezeModal member={member} passcode={passcode} onClose={()=>setShowFreeze(false)} onSaved={()=>{setShowFreeze(false);notify('Freeze request sent to reception.')}}/>}{showEdit&&<MemberSelfEdit member={member} onClose={()=>setShowEdit(false)} notify={notify}/>}{showRules&&<RuleBookView onClose={()=>setShowRules(false)}/>}{showFace&&<MemberFaceScan member={member} passcode={passcode} onClose={()=>setShowFace(false)} notify={notify}/>}</>;
}
function MyWorkout({member,passcode,onBack,notify}:{member:Member;passcode:string;onBack:()=>void;notify:(m:string)=>void}){
  type Ex={exercise_id:string;name:string;gif_url:string|null;category:string|null;muscle_group:string|null;instructions:string|null;posture_tips:string|null;sets:string;reps:string;weight_direction:string;est_weight:string;rest_seconds:string;notes:string};
  type Day={day_number:number|string;day_label:string;exercises:Ex[]};
  type Plan={plan_id:string;name:string;description:string|null;days:Day[]};
  const [loading,setLoading]=useState(true);
  const [tiers,setTiers]=useState<string[]>([]);
  const [plans,setPlans]=useState<Partial<Record<'basic'|'pt'|'prep',Plan>>>({});
  const [tier,setTier]=useState<'basic'|'pt'|'prep'>('basic');
  const [dayIdx,setDayIdx]=useState(0);
  const [modalEx,setModalEx]=useState<Ex|null>(null);
  const load=useCallback(async()=>{
    setLoading(true);
    const {data,error}=await supabase.rpc('warrior_get_my_workout',{p_member_id:member.member_id,p_passcode:passcode});
    if(!error&&data){setTiers((data.tiers_unlocked as string[])??['basic']);setPlans((data.plans as typeof plans)??{});}
    setLoading(false);
  },[member.member_id,passcode]);
  useEffect(()=>{void load()},[load]);
  const availableTabs=(['basic','pt','prep'] as const).filter(t=>tiers.includes(t));
  const plan=plans[tier];
  const day=plan?.days?.[dayIdx];
  return <><Header onBack={onBack}/><main className="portal" style={{maxWidth:720}}>
    <div className="portal-head"><div><p className="eyebrow">Training</p><h1 className="title">My Workout Plan</h1><p className="sub">Tap any exercise to see the full movement guide.</p></div><button className="button ghost" onClick={onBack}><ArrowLeft size={15}/> Back</button></div>
    {loading?<div className="empty">Loading your plan...</div>:<>
      <div style={{display:'flex',gap:6,marginBottom:16}}>
        {availableTabs.map(t=><button key={t} className={tier===t?'button primary':'button ghost'} style={{fontSize:12}} onClick={()=>{setTier(t);setDayIdx(0)}}>{t==='basic'?'Basic':t==='pt'?'PT (Personal Training)':'Prep (Athlete/Bodybuilder)'}</button>)}
      </div>
      {!plan?<div className="card empty" style={{textAlign:'center',padding:'40px 20px'}}><Dumbbell size={28} style={{marginBottom:10,opacity:0.5}}/><br/>{tier==='basic'?'No basic plan has been assigned yet — ask reception.':`No ${tier.toUpperCase()} plan assigned yet.`}</div>:<>
        <div className="card" style={{marginBottom:16}}>
          <div className="card-title">{plan.name}<span>{plan.days.length} day{plan.days.length===1?'':'s'}</span></div>
          {plan.description&&<p className="sub" style={{margin:'4px 0 12px'}}>{plan.description}</p>}
          <div style={{display:'flex',gap:6,overflowX:'auto',paddingBottom:4}}>
            {plan.days.map((d,i)=><button key={i} className={i===dayIdx?'button primary':'button ghost'} style={{fontSize:12,whiteSpace:'nowrap',flexShrink:0}} onClick={()=>setDayIdx(i)}>{d.day_label}</button>)}
          </div>
        </div>
        {day&&(day.exercises.length?<div className="grid" style={{gap:12}}>
          {day.exercises.map((ex,i)=><button key={i} className="card" style={{display:'flex',alignItems:'center',gap:14,textAlign:'left',cursor:'pointer',width:'100%'}} onClick={()=>setModalEx(ex)}>
            <ExerciseVisual url={ex.gif_url} name={ex.name} size={64} animate={false}/>
            <div style={{flex:1}}><b>{ex.name}</b><div className="muted" style={{fontSize:12,marginTop:2}}>{ex.sets} sets × {ex.reps} reps{ex.weight_direction?` · ${ex.weight_direction}`:''}{ex.est_weight?` · ${ex.est_weight}`:''}{ex.rest_seconds?` · ${ex.rest_seconds}s rest`:''}</div></div>
            <Maximize2 size={16} className="muted"/>
          </button>)}
        </div>:<div className="empty">Rest day — no exercises scheduled.</div>)}
      </>}
    </>}
  </main>{modalEx&&<WorkoutGifModal ex={modalEx} member={member} passcode={passcode} tier={tier} plan={plan} dayNumber={Number(day?.day_number)||1} onClose={()=>setModalEx(null)} notify={notify}/>}</>;
}

function WorkoutGifModal({ex,member,passcode,tier,plan,dayNumber,onClose,notify}:{ex:{exercise_id:string;name:string;gif_url:string|null;instructions:string|null;posture_tips:string|null;sets:string;reps:string;weight_direction:string;est_weight:string;rest_seconds:string};member:Member;passcode:string;tier:string;plan:{plan_id:string}|undefined;dayNumber:number;onClose:()=>void;notify:(m:string)=>void}){
  const [setsDone,setSetsDone]=useState(ex.sets||'');
  const [repsDone,setRepsDone]=useState(ex.reps?.replace(/\D/g,'')||'');
  const [weightUsed,setWeightUsed]=useState('');
  const [saving,setSaving]=useState(false);
  const logIt=async()=>{
    setSaving(true);
    const {error}=await supabase.rpc('warrior_log_workout',{p_member_id:member.member_id,p_passcode:passcode,p_exercise_id:ex.exercise_id,p_plan_id:plan?.plan_id??null,p_day_number:dayNumber,p_sets_done:Number(setsDone)||null,p_reps_done:Number(repsDone)||null,p_weight_used:weightUsed?Number(weightUsed):null});
    setSaving(false);
    if(error){notify('Could not log that workout.');return}
    notify(`${ex.name} logged — great work!`);onClose();
  };
  return <div className="modal-backdrop" onClick={onClose} style={{zIndex:200}}>
    <div className="modal" onClick={e=>e.stopPropagation()} style={{maxWidth:480,padding:0,overflow:'hidden'}}>
      <div style={{position:'relative',background:'#000'}}>
        <ExerciseVisual url={ex.gif_url} name={ex.name} contain/>
        <button className="close" onClick={onClose} style={{position:'absolute',top:10,right:10,background:'rgba(0,0,0,0.5)'}}><X/></button>
      </div>
      <div style={{padding:20}}>
        <h2 style={{margin:'0 0 4px'}}>{ex.name}</h2>
        <p className="sub" style={{margin:'0 0 14px'}}>{ex.sets} sets × {ex.reps} reps{ex.weight_direction?` · ${ex.weight_direction}`:''}{ex.est_weight?` · ${ex.est_weight}`:''}{ex.rest_seconds?` · rest ${ex.rest_seconds}s`:''}</p>
        <div style={{marginBottom:14}}><VideoGuideLink name={ex.name}/></div>
        {ex.instructions&&<div style={{marginBottom:12}}><b style={{fontSize:13}}>How to perform</b><p className="sub" style={{margin:'4px 0 0',lineHeight:1.6}}>{ex.instructions}</p></div>}
        {ex.posture_tips&&<div style={{marginBottom:16}}><b style={{fontSize:13,color:'var(--gold)'}}>Posture correction</b><p className="sub" style={{margin:'4px 0 0',lineHeight:1.6}}>{ex.posture_tips}</p></div>}
        <div style={{borderTop:'1px solid var(--border)',paddingTop:14}}>
          <p className="sub" style={{margin:'0 0 8px',fontWeight:600}}>Log what you actually did</p>
          <div className="form-grid">
            <div className="field"><label>Sets done</label><input value={setsDone} onChange={e=>setSetsDone(e.target.value)}/></div>
            <div className="field"><label>Reps done</label><input value={repsDone} onChange={e=>setRepsDone(e.target.value)}/></div>
            <div className="field"><label>Weight (kg, optional)</label><input value={weightUsed} onChange={e=>setWeightUsed(e.target.value)} placeholder="e.g. 20"/></div>
          </div>
          <button className="button primary full" style={{marginTop:12}} disabled={saving} onClick={logIt}><CheckCircle2 size={15}/> {saving?'Saving...':'Log this workout'}</button>
        </div>
      </div>
    </div>
  </div>;
}

function FreezeModal({member,passcode,onClose,onSaved}:{member:Member;passcode:string;onClose:()=>void;onSaved:()=>void}){
  const [reason,setReason]=useState('');const [saving,setSaving]=useState(false);
  const submit=async(e:FormEvent)=>{e.preventDefault();setSaving(true);const {error}=await supabase.rpc('member_request_freeze',{p_member_id:member.member_id,p_passcode:passcode,p_reason:reason});setSaving(false);if(!error)onSaved()};
  return <div className="modal-backdrop"><form className="modal" onSubmit={submit}><div className="modal-head"><div><p className="eyebrow">Freeze request</p><h2 style={{margin:0}}>Pause your membership</h2><p className="sub">Reception will review and confirm your freeze period.</p></div><button type="button" className="close" onClick={onClose}><X/></button></div><div className="field full"><label>Reason (optional)</label><textarea rows={3} value={reason} onChange={e=>setReason(e.target.value)} placeholder="e.g. traveling for 3 weeks"/></div><div style={{display:'flex',justifyContent:'flex-end',gap:10,marginTop:22}}><button type="button" className="button ghost" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving}>{saving?'Sending...':'Send request'}</button></div></form></div>;
}
function RenewModal({member,passcode,onClose,onSaved}:{member:Member;passcode:string;onClose:()=>void;onSaved:()=>void}){
  const { packages, loading: packagesLoading } = usePackages();
  const [pkg,setPkg]=useState('');const [saving,setSaving]=useState(false);const [submitted,setSubmitted]=useState(false);const [vpa,setVpa]=useState('');
  useEffect(()=>{ if(!pkg && packages.length) setPkg(packages[0].name); },[packages,pkg]);
  const price = packages.find(p=>p.name===pkg)?.price ?? 0;
  useEffect(()=>{void supabase.from('gym_settings').select('value').eq('key','upi_vpa').maybeSingle().then(({data})=>setVpa(data?.value||''))},[]);
  const submit=async(e:FormEvent)=>{e.preventDefault();setSaving(true);const {error}=await supabase.rpc('member_request_renewal',{p_member_id:member.member_id,p_passcode:passcode,p_package_name:pkg});setSaving(false);if(!error){setSubmitted(true);onSaved()}};
  if(submitted) return <div className="modal-backdrop"><div className="modal" style={{textAlign:'center'}}><div className="modal-head"><div><p className="eyebrow">Request sent</p><h2 style={{margin:0}}>Pay {money(price)} to activate</h2></div><button type="button" className="close" onClick={onClose}><X/></button></div>{vpa?<><div style={{display:'flex',justifyContent:'center',margin:'16px 0'}}><UpiQr vpa={vpa} amount={price} note={`${member.member_id} ${pkg}`} size={180}/></div><p className="sub">Scan with any UPI app, then show reception the payment confirmation.</p></>:<p className="sub">Reception will share a payment link or collect this in person.</p>}<button className="button primary full" style={{marginTop:16}} onClick={onClose}>Done</button></div></div>;
  return <div className="modal-backdrop"><form className="modal" onSubmit={submit}><div className="modal-head"><div><p className="eyebrow">Renewal request</p><h2 style={{margin:0}}>Renew your membership</h2><p className="sub">This creates a pending invoice you can pay instantly via UPI, or at reception.</p></div><button type="button" className="close" onClick={onClose}><X/></button></div><div className="form-grid"><div className="field full"><label>Choose package</label><PackagePicker packages={packages} value={pkg} onChange={setPkg} disabled={packagesLoading} /></div></div><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:10}}><span className="muted">Amount due</span><b>{money(price)}</b></div><div style={{display:'flex',justifyContent:'flex-end',gap:10,marginTop:22}}><button type="button" className="button ghost" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving||!pkg}>{saving?'Sending...':'Send request'}</button></div></form></div>;
}
function Calculators({notify}:{notify:(m:string)=>void}){const [height,setHeight]=useState('175');const [weight,setWeight]=useState('75');const bmi=(Number(weight)/(Number(height)/100)**2||0).toFixed(1);const [oneRmWeight,setOneRmWeight]=useState('60');const [reps,setReps]=useState('8');const oneRm=(Number(oneRmWeight)*(1+Number(reps)/30)||0).toFixed(1);const [age,setAge]=useState('28');const bmr=(10*Number(weight)+6.25*Number(height)-5*Number(age)+5||0).toFixed(0);const [activity,setActivity]=useState('1.55');const tdee=(Number(bmr)*Number(activity)||0).toFixed(0);const [neck,setNeck]=useState('38');const [waist,setWaist]=useState('85');const [sex,setSex]=useState('Male');const [hip,setHip]=useState('95');const bodyFat=sex==='Male'?(495/(1.0324-0.19077*Math.log10(Number(waist)-Number(neck))+0.15456*Math.log10(Number(height)))-450):(495/(1.29579-0.35004*Math.log10(Number(waist)+Number(hip)-Number(neck))+0.22100*Math.log10(Number(height)))-450);return <section style={{marginTop:32}}><div className="card-title">Performance lab <span>Personal analytics</span></div><div className="grid calc-grid"><div className="card"><div className="card-title"><BarChart3 size={16} color="var(--cyan)"/> BMI engine</div><div className="form-grid"><div className="field"><label>Height (cm)</label><input type="number" value={height} onChange={e=>setHeight(e.target.value)}/></div><div className="field"><label>Weight (kg)</label><input type="number" value={weight} onChange={e=>setWeight(e.target.value)}/></div></div><div className="calc-result">{bmi}</div><div className="result-label">{Number(bmi)<18.5?'Below range':Number(bmi)<25?'Healthy range':'Above range'}</div></div><div className="card"><div className="card-title"><Zap size={16} color="var(--gold)"/> 1RM estimator</div><div className="form-grid"><div className="field"><label>Weight (kg)</label><input type="number" value={oneRmWeight} onChange={e=>setOneRmWeight(e.target.value)}/></div><div className="field"><label>Reps</label><input type="number" value={reps} onChange={e=>setReps(e.target.value)}/></div></div><div className="calc-result">{oneRm} kg</div><div className="result-label">Estimated one-rep max</div></div><div className="card"><div className="card-title"><Activity size={16} color="var(--green)"/> BMR baseline</div><div className="field"><label>Age</label><input type="number" value={age} onChange={e=>setAge(e.target.value)}/></div><div className="calc-result">{bmr}</div><div className="result-label">Estimated calories / day</div></div><div className="card"><div className="card-title"><Flame size={16} color="var(--red)"/> TDEE (with activity)</div><div className="field"><label>Activity level</label><select value={activity} onChange={e=>setActivity(e.target.value)}><option value="1.2">Sedentary (desk job)</option><option value="1.375">Light (1-3 workouts/week)</option><option value="1.55">Moderate (3-5 workouts/week)</option><option value="1.725">Heavy (6-7 workouts/week)</option><option value="1.9">Athlete (2x/day)</option></select></div><div className="calc-result">{tdee}</div><div className="result-label">Calories to maintain current weight</div></div><div className="card"><div className="card-title"><Target size={16} color="var(--gold)"/> Body fat % (Navy method)</div><div className="form-grid"><div className="field"><label>Sex</label><select value={sex} onChange={e=>setSex(e.target.value)}><option>Male</option><option>Female</option></select></div><div className="field"><label>Neck (cm)</label><input type="number" value={neck} onChange={e=>setNeck(e.target.value)}/></div><div className="field"><label>Waist (cm)</label><input type="number" value={waist} onChange={e=>setWaist(e.target.value)}/></div>{sex==='Female'&&<div className="field"><label>Hip (cm)</label><input type="number" value={hip} onChange={e=>setHip(e.target.value)}/></div>}</div><div className="calc-result">{isFinite(bodyFat)&&bodyFat>0?bodyFat.toFixed(1):'—'}%</div><div className="result-label">Estimated body fat</div></div><div className="card"><div className="card-title"><DropletIcon/> Hydration target</div><div className="calc-result">{(Number(weight)*.035).toFixed(1)} L</div><div className="result-label">Daily baseline · add 500ml per workout</div></div><div className="card"><div className="card-title"><HeartIcon/> Cardio HR zone</div><div className="calc-result">{Math.round(208-.7*Number(age))}</div><div className="result-label">Estimated max heart rate</div></div><div className="card"><div className="card-title"><Calculator size={16} color="var(--blue)"/> Macro guide</div><div className="calc-result">{Number(weight)*2}g</div><div className="result-label">Daily protein target</div><div style={{display:'flex',justifyContent:'space-between',marginTop:10,fontSize:12}}><span className="muted">Carbs</span><b>{Math.round(Number(tdee)*0.4/4)}g</b><span className="muted">Fat</span><b>{Math.round(Number(tdee)*0.25/9)}g</b></div></div></div></section>}
function DropletIcon(){return <span style={{color:'var(--cyan)'}}>◈</span>} function HeartIcon(){return <span style={{color:'var(--red)'}}>♡</span>}



function VillainGate({ onBack, notify }: { onBack: () => void; notify: (m: string) => void }) {
  const [passcode, setPasscode] = useState<string | null>(() => sessionStorage.getItem(VILLAIN_SESSION_KEY));
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [lockedFor, setLockedFor] = useState(0);
  useEffect(() => {
    if (lockedFor <= 0) return;
    const iv = setInterval(() => setLockedFor(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(iv);
  }, [lockedFor]);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!pass.trim()) { setError('Please enter the passcode.'); return; }
    setChecking(true);
    const { data } = await supabase.rpc('verify_owner_passcode', { p_passcode: pass });
    if (data === true) { sessionStorage.setItem(VILLAIN_SESSION_KEY, pass); setPasscode(pass); notify('Villain vault unlocked.'); setChecking(false); return; }
    const { data: remaining } = await supabase.rpc('owner_lockout_seconds_remaining');
    setChecking(false);
    if (typeof remaining === 'number' && remaining > 0) { setLockedFor(remaining); setError(`Too many wrong attempts. Locked for ${Math.ceil(remaining/60)} more minute(s).`); }
    else { setError('Incorrect passcode.'); }
    setPass('');
  };
  if (passcode) return <VillainVault onBack={onBack} notify={notify} passcode={passcode} onLock={() => { sessionStorage.removeItem(VILLAIN_SESSION_KEY); setPasscode(null); }} />;
  return <main className="portal-login"><div className="card" style={{maxWidth:380,margin:'8vh auto'}}>
    <div style={{display:'flex',justifyContent:'center',marginBottom:14}}><img src="/brand/owner-photo.png" alt="" className="villain-photo" width={64} height={64} /></div>
    <p className="eyebrow" style={{textAlign:'center'}}>Owner only</p>
    <h1 className="title" style={{textAlign:'center'}}>Villain Vault</h1>
    <p className="sub" style={{textAlign:'center'}}>This is your private master control. Enter the passcode.</p>
    <form onSubmit={submit} style={{marginTop:24}}>
      <div className="field"><label htmlFor="owner-pass">Passcode</label><input id="owner-pass" autoFocus required type="password" inputMode="numeric" autoComplete="current-password" value={pass} onChange={e=>setPass(e.target.value)} placeholder="••••••" disabled={lockedFor>0} aria-invalid={!!error} aria-describedby={error ? 'owner-pass-err' : undefined}/></div>
      {error && <p id="owner-pass-err" className="error" role="alert" style={{fontSize:12}}>{error}</p>}
      <button className="button primary" style={{width:'100%',justifyContent:'center',marginTop:18}} disabled={checking||lockedFor>0}><Lock size={15}/> {lockedFor>0?`Locked · ${Math.floor(lockedFor/60)}:${String(lockedFor%60).padStart(2,'0')}`:checking?'Checking...':'Unlock vault'}</button>
    </form>
    <button className="button ghost" style={{width:'100%',justifyContent:'center',marginTop:10}} onClick={onBack}><ArrowLeft size={14}/> Back to desk</button>
    <p className="muted" style={{fontSize:11,marginTop:16,textAlign:'center',lineHeight:1.6}}><ShieldAlert size={12} style={{verticalAlign:'middle',marginRight:4}}/>Locks for 15 minutes after 5 wrong attempts. Keep this passcode private; you can change it in Settings.</p>
  </div></main>;
}

function VillainVault({ onBack, onLock, notify, passcode }: { onBack: () => void; onLock: () => void; notify: (m: string) => void; passcode: string }) {
  const [tab, setTab] = useState<'overview' | 'finance' | 'staff' | 'vault' | 'packages' | 'settings' | 'data' | 'rules' | 'fines' | 'workouts' | 'gate' | 'agent' | 'money' | 'hub' | 'social' | 'astro' | 'keys'>('overview');
  const [members, setMembers] = useState<Member[]>([]);
  const [billing, setBilling] = useState<Billing[]>([]);
  const [expenses, setExpenses] = useState<{ id: number; expense_name: string | null; amount: number | null; expense_date: string | null; category?: string | null; payment_mode?: string | null }[]>([]);
  const [attendance, setAttendance] = useState<AttendanceLog[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const [m, b, e, a, s] = await Promise.all([
      supabase.rpc('admin_list_members', { p_passcode: passcode }),
      supabase.rpc('admin_list_billing', { p_passcode: passcode }),
      supabase.rpc('admin_list_expenses', { p_passcode: passcode }),
      supabase.rpc('admin_list_attendance', { p_passcode: passcode, p_limit: 50 }),
      supabase.rpc('admin_list_staff', { p_passcode: passcode }),
    ]);
    setMembers(m.data ?? []); setBilling(b.data ?? []); setExpenses(e.data ?? []); setAttendance(a.data ?? []); setStaff((s.data as Staff[]) ?? []);
    setLoading(false);
  }, [passcode]);
  useEffect(() => { void load(); }, [load]);
  const revenue = billing.reduce((s, x) => s + (x.paid ?? 0), 0);
  const expenseTotal = expenses.reduce((s, x) => s + (x.amount ?? 0), 0);
  const net = revenue - expenseTotal;
  const [navOpen,setNavOpen]=useState(false);
  return <><Header onBack={onBack} /><button className="mobile-menu-btn" onClick={()=>setNavOpen(true)}><Menu size={18}/> Menu</button><div className="shell">{navOpen&&<div className="nav-backdrop" onClick={()=>setNavOpen(false)}/>}<aside className={navOpen?'sidebar open':'sidebar'}>
    <button className="close mobile-close" onClick={()=>setNavOpen(false)}><X/></button>
    <div className="side-label">Villain vault</div>
    <nav className="nav">
      {([['overview','Master overview',Skull],['finance','Financial Planner',BarChart3],['staff','Staff control',UserPlus],['gate','Kiosk & face scan',Radio],['vault','Member Vault Access',KeyRound],['packages','Packages',Dumbbell],['workouts','Workout Hub (PT/Prep)',Dumbbell],['rules','Gym Rule Book',FileText],['fines','Fines & Punishments',ShieldAlert],['money','Money Agent',TrendingUp],['social','Social Sales Inbox',MessageSquare],['keys','API & Connections',KeyRound],['hub','AI Agent Hub',Bot],['astro','Astro Master',Sparkles],['agent','AI Night Agent',Bot],['settings','Payment Settings',CreditCard],['data','Data & exports',Download]] as const).map(([key,label,Icon]) =>
        <button key={key} className={tab===key?'active':''} onClick={()=>{setTab(key);setNavOpen(false)}}><Icon size={16}/>{label}</button>)}
    </nav>
    <button className="button ghost" style={{margin:'20px 14px',width:'calc(100% - 28px)'}} onClick={onLock}><Lock size={14}/> Lock vault</button>
  </aside><main className="content">
    {tab === 'overview' && <>
      <div className="page-head"><div><p className="eyebrow">Owner-only intelligence</p><h1 className="title">Everything, at once.</h1><p className="sub">No filtering, no staff-facing limits — the full picture.</p></div><button className="button" onClick={load}><RefreshCw size={15}/> Refresh</button></div>
      <div className="grid stats">
        <Stat icon={Users} label="Total warriors" value={members.length} foot="All-time registrations" color="var(--gold)" />
        <Stat icon={CircleDollarSign} label="Gross revenue" value={money(revenue)} foot="Collected across all invoices" color="var(--green)" />
        <Stat icon={Wallet} label="Total expenses" value={money(expenseTotal)} foot="All logged outflow" color="var(--red)" />
        <Stat icon={BarChart3} label="Net position" value={money(net)} foot={net >= 0 ? 'Profitable' : 'Running at a loss'} color={net >= 0 ? 'var(--cyan)' : 'var(--red)'} />
      </div>
      {loading ? <div className="empty">Loading vault data...</div> : <div className="card"><div className="card-title">Recent floor activity <span>Last 50 punches</span></div>{attendance.length ? <div className="activity">{attendance.slice(0,10).map(x=><div className="activity-item" key={x.id}><div className="activity-icon"><UserCheck size={15}/></div><div className="activity-copy"><b>{x.member_id}</b> {x.punch_out_time?'completed a session':'checked in'}<small>{x.punch_in_time?new Date(x.punch_in_time).toLocaleString():''}</small></div></div>)}</div> : <div className="empty">No attendance yet.</div>}</div>}
    </>}
    {tab === 'gate' && <FaceAdmin passcode={passcode} members={members} notify={notify} />}
    {tab === 'rules' && <RuleBookEditor passcode={passcode} notify={notify} />}
    {tab === 'fines' && <FinesDesk passcode={passcode} members={members} isOwner notify={notify} />}
    {tab === 'agent' && <AgentDesk passcode={passcode} notify={notify} />}
    {tab === 'social' && <Suspense fallback={<div className="panel" style={{padding:20}}>Loading…</div>}><SocialInbox passcode={passcode} notify={notify} /></Suspense>}
    {tab === 'keys' && <Suspense fallback={<div className="panel" style={{padding:20}}>Loading…</div>}><ApiConnections passcode={passcode} notify={notify} /></Suspense>}
    {tab === 'hub' && <Suspense fallback={<div className="panel" style={{padding:20}}>Loading…</div>}><AgentHub passcode={passcode} notify={notify} /></Suspense>}
    {tab === 'astro' && <Suspense fallback={<div className="panel" style={{padding:20}}>Loading…</div>}><AstroMaster passcode={passcode} notify={notify} /></Suspense>}
    {tab === 'money' && <MoneyDesk passcode={passcode} notify={notify} />}
    {tab === 'staff' && <StaffControl staff={staff} passcode={passcode} onRefresh={load} notify={notify} />}
    {tab === 'vault' && <MemberVaultAccess members={members} passcode={passcode} notify={notify} />}
    {tab === 'packages' && <PackageManager passcode={passcode} notify={notify} />}
    {tab === 'workouts' && <WorkoutHubShared passcode={passcode} allowedTiers={['basic','pt','prep']} members={members} notify={notify} />}
    {tab === 'packages' && <PackageManager passcode={passcode} notify={notify} />}
    {tab === 'settings' && <PaymentSettings passcode={passcode} notify={notify} />}
    {tab === 'finance' && <FinancePlanner billing={billing} expenses={expenses} members={members} />}
    {tab === 'data' && <>
      <div className="page-head"><div><p className="eyebrow">Full data control</p><h1 className="title">Data & exports</h1><p className="sub">Download raw records for backup or offline analysis.</p></div></div>
      <div className="grid layout-2">
        <div className="card"><div className="card-title">Members <span>{members.length} records</span></div><button className="button primary" onClick={()=>downloadCsv('members.csv',members as unknown as Record<string,unknown>[])}><Download size={15}/> Export members CSV</button></div>
        <div className="card"><div className="card-title">Billing <span>{billing.length} records</span></div><button className="button primary" onClick={()=>downloadCsv('billing.csv',billing as unknown as Record<string,unknown>[])}><Download size={15}/> Export billing CSV</button></div>
        <div className="card"><div className="card-title">Expenses <span>{expenses.length} records</span></div><button className="button primary" onClick={()=>downloadCsv('expenses.csv',expenses as unknown as Record<string,unknown>[])}><Download size={15}/> Export expenses CSV</button></div>
        <div className="card"><div className="card-title">Attendance <span>{attendance.length} records</span></div><button className="button primary" onClick={()=>downloadCsv('attendance.csv',attendance as unknown as Record<string,unknown>[])}><Download size={15}/> Export attendance CSV</button></div>
      </div>
    </>}
  </main></div></>;
}

function StaffControl({ staff, passcode, onRefresh, notify }: { staff: Staff[]; passcode: string; onRefresh: () => void; notify: (m: string) => void }) {
  const [form, setForm] = useState({ name: '', role: 'Trainer', phone: '', passcode: '' });
  const [saving, setSaving] = useState(false);
  const add = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true);
    const { error } = await supabase.rpc('admin_add_staff', { p_passcode: passcode, p_name: form.name, p_role: form.role, p_phone: form.phone, p_staff_passcode: form.passcode || null });
    setSaving(false);
    if (error) { notify('Could not add staff member.'); return; }
    setForm({ name: '', role: 'Trainer', phone: '', passcode: '' }); notify(`${form.name} added to staff.`); onRefresh();
  };
  const toggle = async (s: Staff) => { await supabase.rpc('admin_toggle_staff', { p_passcode: passcode, p_staff_id: s.id }); onRefresh(); };
  const remove = async (s: Staff) => { await supabase.rpc('admin_remove_staff', { p_passcode: passcode, p_staff_id: s.id }); notify(`${s.name} removed.`); onRefresh(); };
  return <><div className="page-head"><div><p className="eyebrow">Owner control</p><h1 className="title">Staff accounts</h1><p className="sub">Add, disable, or remove staff who can use the Administration desk.</p></div></div>
    <div className="grid layout-2">
      <div className="card"><div className="card-title">Add staff member</div>
        <form onSubmit={add} className="form-grid">
          <div className="field"><label>Full name</label><input required value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} /></div>
          <div className="field"><label>Role</label><select value={form.role} onChange={e=>setForm(f=>({...f,role:e.target.value}))}><option>Trainer</option><option>Front Desk</option><option>Nutrition Coach</option><option>Manager</option></select></div>
          <div className="field"><label>Phone</label><input value={form.phone} onChange={e=>setForm(f=>({...f,phone:e.target.value}))} /></div>
          <div className="field"><label>Login passcode</label><input value={form.passcode} onChange={e=>setForm(f=>({...f,passcode:e.target.value}))} placeholder="Auto-generated if blank" /></div>
          <button className="button primary full" disabled={saving} style={{gridColumn:'1 / -1'}}><UserPlus size={15}/> {saving?'Saving...':'Add staff member'}</button>
        </form>
      </div>
      <div className="card"><div className="card-title">Current staff <span>{staff.length} on file</span></div>
        {staff.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
          {staff.map(s => <tr key={s.id}><td><b>{s.name}</b><div className="muted">{s.phone||'—'}</div></td><td>{s.role}</td><td><span className={s.active?'pill':'pill red'}>{s.active?'ACTIVE':'DISABLED'}</span></td>
            <td style={{display:'flex',gap:6}}><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>toggle(s)}><KeyRound size={13}/></button><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>remove(s)}><Trash2 size={13}/></button></td></tr>)}
        </tbody></table></div> : <div className="empty">No staff added yet.</div>}
      </div>
    </div></>;
}

type DiaryEntry = { id: string; entry_date: string; author: string; tag: string; title: string; note: string; created_at?: string };
const DIARY_TAGS = ['General', 'Finance', 'Maintenance', 'Incident', 'Staff', 'Marketing'] as const;

function Diary({ notify }: { notify: (m: string) => void }) {
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTag, setFilterTag] = useState<string>('All');
  const [form, setForm] = useState({ author: '', tag: 'General', title: '', note: '' });
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => { setLoading(true); const { data } = await supabase.rpc('admin_diary_list', { p_passcode: adminPass() }); setEntries((data as DiaryEntry[]) ?? []); setLoading(false); }, []);
  useEffect(() => { void load(); }, [load]);
  const add = async (e: FormEvent) => {
    e.preventDefault(); if (!form.title.trim()) { notify('Add a title first.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('admin_diary_add', { p_passcode: adminPass(), p_author: form.author || 'Staff', p_tag: form.tag, p_title: form.title, p_note: form.note });
    setSaving(false);
    if (error) { notify('Could not save entry.'); return; }
    setForm({ author: form.author, tag: 'General', title: '', note: '' }); notify('Diary entry saved.'); void load();
  };
  const remove = async (id: string) => { await supabase.rpc('admin_diary_delete', { p_passcode: adminPass(), p_id: id }); void load(); };
  const shown = filterTag === 'All' ? entries : entries.filter(e => e.tag === filterTag);
  return <>
    <div className="page-head"><div><p className="eyebrow">Daily log</p><h1 className="title">Gym Diary</h1><p className="sub">Every note, incident, decision, and reminder — dated and searchable, in one place.</p></div></div>
    <div className="grid layout-2">
      <div className="card"><div className="card-title">New entry</div>
        <form onSubmit={add} className="form-grid">
          <div className="field"><label>Your name</label><input value={form.author} onChange={e=>setForm(f=>({...f,author:e.target.value}))} placeholder="e.g. Ramesh (Front Desk)" /></div>
          <div className="field"><label>Category</label><select value={form.tag} onChange={e=>setForm(f=>({...f,tag:e.target.value}))}>{DIARY_TAGS.map(t=><option key={t}>{t}</option>)}</select></div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Title</label><input required value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))} placeholder="e.g. AC repaired in weight room" /></div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Notes</label><textarea rows={4} value={form.note} onChange={e=>setForm(f=>({...f,note:e.target.value}))} placeholder="Details, follow-ups, amounts, names..." /></div>
          <button className="button primary full" disabled={saving} style={{gridColumn:'1 / -1'}}><FileText size={15}/> {saving?'Saving...':'Add to diary'}</button>
        </form>
      </div>
      <div className="card">
        <div className="card-title">Entries <span>{shown.length} shown</span></div>
        <div className="field" style={{marginBottom:14}}><select value={filterTag} onChange={e=>setFilterTag(e.target.value)}><option>All</option>{DIARY_TAGS.map(t=><option key={t}>{t}</option>)}</select></div>
        {loading ? <div className="empty">Loading...</div> : shown.length ? <div className="activity">{shown.map(e => <div className="activity-item" key={e.id}><div className="activity-icon"><FileText size={15}/></div><div className="activity-copy" style={{flex:1}}><b>{e.title}</b> <span className="pill" style={{marginLeft:6}}>{e.tag}</span><br/>{e.note && <span style={{color:'#8b9bb0'}}>{e.note}</span>}<small>{e.entry_date} · {e.author}</small></div><button className="button ghost" style={{padding:'6px 8px',height:'fit-content'}} onClick={()=>remove(e.id)}><Trash2 size={13}/></button></div>)}</div> : <div className="empty">No entries yet.</div>}
      </div>
    </div>
  </>;
}

function FinancePlanner({ billing, expenses, members }: { billing: Billing[]; expenses: { id: number; expense_name: string | null; amount: number | null; expense_date: string | null; category?: string | null; payment_mode?: string | null }[]; members: Member[] }) {
  const revenue = billing.reduce((s, x) => s + (x.paid ?? 0), 0);
  const outstanding = billing.reduce((s, x) => s + (x.due ?? 0), 0);
  const expenseTotal = expenses.reduce((s, x) => s + (x.amount ?? 0), 0);
  const net = revenue - expenseTotal;
  const activeMembers = members.filter(m => m.expiry_date && daysLeft(m.expiry_date) > 0).length;
  const avgRevenuePerMember = activeMembers > 0 ? revenue / activeMembers : 0;
  const [goalAmount, setGoalAmount] = useState('100000');
  const [months, setMonths] = useState('6');
  const monthlySavingNeeded = (Number(goalAmount) / Math.max(1, Number(months))) || 0;
  const monthsToGoalAtCurrentNet = net > 0 ? (Number(goalAmount) / net).toFixed(1) : '—';
  const [fixedCost, setFixedCost] = useState('40000');
  const [pricePerMember, setPricePerMember] = useState('1500');
  const breakEvenMembers = Math.ceil(Number(fixedCost) / Math.max(1, Number(pricePerMember)));
  return <>
    <div className="page-head"><div><p className="eyebrow">Real numbers, no guesswork</p><h1 className="title">Financial Planner</h1><p className="sub">Built off your live billing and expense records — updates automatically as new invoices and expenses come in.</p></div></div>
    <div className="grid stats">
      <Stat icon={CircleDollarSign} label="Collected revenue" value={money(revenue)} foot="All-time" color="var(--green)" />
      <Stat icon={Clock3} label="Outstanding dues" value={money(outstanding)} foot="Uncollected" color="var(--red)" />
      <Stat icon={Wallet} label="Total expenses" value={money(expenseTotal)} foot="All-time" color="var(--gold)" />
      <Stat icon={BarChart3} label="Net position" value={money(net)} foot={net>=0?'Profitable':'Running at a loss'} color={net>=0?'var(--cyan)':'var(--red)'} />
    </div>
    <div className="grid layout-2" style={{marginTop:24}}>
      <div className="card"><div className="card-title">Savings goal planner</div>
        <div className="form-grid">
          <div className="field"><label>Goal amount (₹)</label><input type="number" value={goalAmount} onChange={e=>setGoalAmount(e.target.value)} /></div>
          <div className="field"><label>Target months</label><input type="number" value={months} onChange={e=>setMonths(e.target.value)} /></div>
        </div>
        <div className="calc-result">{money(monthlySavingNeeded)}<span style={{fontSize:13,color:'#8b9bb0',marginLeft:8}}>/ month needed</span></div>
        <div className="result-label">At your current monthly net, this goal is ~{monthsToGoalAtCurrentNet} months away.</div>
      </div>
      <div className="card"><div className="card-title">Break-even calculator</div>
        <div className="form-grid">
          <div className="field"><label>Monthly fixed costs (₹)</label><input type="number" value={fixedCost} onChange={e=>setFixedCost(e.target.value)} /></div>
          <div className="field"><label>Avg. price per member (₹)</label><input type="number" value={pricePerMember} onChange={e=>setPricePerMember(e.target.value)} /></div>
        </div>
        <div className="calc-result">{breakEvenMembers}<span style={{fontSize:13,color:'#8b9bb0',marginLeft:8}}>members needed</span></div>
        <div className="result-label">To cover fixed costs each month at this price point.</div>
      </div>
      <div className="card"><div className="card-title">Per-member economics</div>
        <div className="calc-result">{money(avgRevenuePerMember)}</div>
        <div className="result-label">Average revenue per active member ({activeMembers} active)</div>
      </div>
      <div className="card"><div className="card-title">Collection health</div>
        <div className="calc-result">{revenue+outstanding>0?Math.round(revenue/(revenue+outstanding)*100):0}%</div>
        <div className="result-label">Of billed amount actually collected — chase the rest via Billing tab</div>
      </div>
    </div>
  </>;
}

const FLYER_TEMPLATES = [
  { id: 'offer', name: 'Membership Offer', bg: '#0d1520', accent: '#e9b949' },
  { id: 'newbatch', name: 'New Batch Open', bg: '#101a12', accent: '#55d98a' },
  { id: 'festival', name: 'Festival Special', bg: '#1a0d12', accent: '#ff5c68' },
  { id: 'announcement', name: 'General Announcement', bg: '#0d1520', accent: '#36d8d3' },
] as const;

const FLYER_OCCASIONS = [
  { id: 'offer', label: 'Membership offer' },
  { id: 'newbatch', label: 'New batch open' },
  { id: 'festival', label: 'Festival special' },
  { id: 'announcement', label: 'General announcement' },
  { id: 'warning', label: 'Warning (rules/safety)' },
  { id: 'reminder', label: 'Reminder (dues/renewal)' },
] as const;

function FlyerStudio({ notify }: { notify: (m: string) => void }) {
  const [template, setTemplate] = useState<typeof FLYER_TEMPLATES[number]>(FLYER_TEMPLATES[0]);
  const [occasion, setOccasion] = useState<typeof FLYER_OCCASIONS[number]['id']>('offer');
  const [brief, setBrief] = useState('20% off annual membership, this week only');
  const [drafting, setDrafting] = useState(false);
  const [aiEngine, setAiEngine] = useState('');
  const [headline, setHeadline] = useState('NEW YEAR OFFER');
  const [subline, setSubline] = useState('Flat 20% off on annual membership');
  const [footer, setFooter] = useState('BHAJRANG FITNESS · Call now to book your slot');
  const [posting, setPosting] = useState(false);
  const draftWithAI = async () => {
    setDrafting(true); setAiEngine('');
    const occasionLabel = FLYER_OCCASIONS.find(o => o.id === occasion)?.label || occasion;
    const prompt = `Write short flyer copy for a gym named Bhajrang Fitness. Occasion: ${occasionLabel}. Owner's brief: ${brief || occasionLabel}. Respond with EXACTLY three lines and nothing else — no numbering, no quotes: Line 1 = a punchy headline, max 6 words. Line 2 = one supporting sentence, max 16 words. Line 3 = a short footer or call-to-action, max 10 words, may include "BHAJRANG FITNESS".`;
    try {
      const { data } = await supabase.functions.invoke('ai-coach', { body: { prompt, passcode: adminPass() } });
      if (data?.configured && data?.text) {
        const lines = String(data.text).split('\n').map((l: string) => l.replace(/^[-•\d.]+\s*/, '').trim()).filter(Boolean);
        if (lines[0]) setHeadline(lines[0]);
        if (lines[1]) setSubline(lines[1]);
        if (lines[2]) setFooter(lines[2]);
        setAiEngine(data.engine);
        notify(`Draft written by ${data.engine === 'gemini' ? 'Gemini' : 'Groq'} — edit anything before sending.`);
        setDrafting(false); return;
      }
    } catch { /* fall through to template */ }
    const fallback: Record<string, [string, string, string]> = {
      offer: ['LIMITED TIME OFFER', brief || 'Special pricing on memberships this week', 'BHAJRANG FITNESS · Call now to book your slot'],
      newbatch: ['NEW BATCH STARTING', brief || 'Limited seats — early morning & evening slots', 'BHAJRANG FITNESS · Enroll at reception'],
      festival: ['FESTIVAL SPECIAL', brief || 'Celebrate with a special membership discount', 'BHAJRANG FITNESS · Offer valid this week only'],
      announcement: ['ANNOUNCEMENT', brief || 'Important update for all members', 'BHAJRANG FITNESS · Reception desk'],
      warning: ['GYM RULES REMINDER', brief || 'Please follow safety and equipment guidelines', 'BHAJRANG FITNESS · Thank you for cooperating'],
      reminder: ['RENEWAL REMINDER', brief || 'Your membership renewal is due soon', 'BHAJRANG FITNESS · Renew at reception or in the app'],
    };
    const [h, s, f] = fallback[occasion] || fallback.announcement;
    setHeadline(h); setSubline(s); setFooter(f);
    notify('Draft written (template mode — connect Gemini/Groq for AI-written copy).');
    setDrafting(false);
  };
  const postAsNotice = async () => {
    setPosting(true);
    await supabase.rpc('admin_notice_add', { p_passcode: adminPass(), p_title: headline, p_body: `${subline}\n${footer}` });
    setPosting(false);
    notify('Posted to every member\'s Warrior app under Notices.');
  };
  const shareOnWhatsApp = () => {
    const text = `${headline}\n${subline}\n${footer}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };
  const [canvasKey, setCanvasKey] = useState(0);
  const [logoImg] = useState(() => { const img = new Image(); img.src = '/brand/logo.png'; return img; });
  const [logoLoaded, setLogoLoaded] = useState(false);
  useEffect(() => { if (logoImg.complete) setLogoLoaded(true); else logoImg.onload = () => setLogoLoaded(true); }, [logoImg]);
  const draw = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const W = 1080, H = 1350; canvas.width = W; canvas.height = H;
    ctx.fillStyle = template.bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = template.accent; ctx.lineWidth = 6; ctx.strokeRect(30, 30, W - 60, H - 60);
    if (logoLoaded && logoImg.naturalWidth) {
      const targetW = 420; const targetH = targetW * (logoImg.naturalHeight / logoImg.naturalWidth);
      ctx.drawImage(logoImg, (W - targetW) / 2, 55, targetW, targetH);
    } else {
      ctx.fillStyle = template.accent; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('BHAJRANG FITNESS', W / 2, 150);
    }
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 76px sans-serif'; ctx.textAlign = 'center';
    wrapText(ctx, headline.toUpperCase(), W / 2, 520, 900, 84);
    ctx.fillStyle = template.accent; ctx.font = '42px sans-serif';
    wrapText(ctx, subline, W / 2, 720, 850, 54);
    ctx.fillStyle = '#c7d2e0'; ctx.font = '30px sans-serif';
    ctx.fillText(footer, W / 2, H - 90);
  }, [template, headline, subline, footer, logoLoaded, logoImg]);
  const canvasRef = useCallback((node: HTMLCanvasElement | null) => draw(node), [draw]);
  const download = () => { const canvas = document.getElementById('flyer-canvas') as HTMLCanvasElement | null; if (!canvas) return; const link = document.createElement('a'); link.download = `flyer-${template.id}.png`; link.href = canvas.toDataURL('image/png'); link.click(); };
  return <>
    <div className="page-head"><div><p className="eyebrow">Zero-cost design + AI copy</p><h1 className="title">Flyer Studio</h1><p className="sub">Draft the words with AI, tweak the design, then download or send. Nothing posts anywhere until you choose to.</p></div>{aiEngine&&<span className="pill">{aiEngine.toUpperCase()+' LIVE'}</span>}</div>
    <div className="card" style={{marginBottom:16}}>
      <div className="card-title">1 · Draft copy with AI<span>Editable — nothing is final</span></div>
      <div className="form-grid">
        <div className="field"><label>Occasion</label><select value={occasion} onChange={e=>setOccasion(e.target.value as typeof occasion)}>{FLYER_OCCASIONS.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></div>
        <div className="field" style={{gridColumn:'2 / -1'}}><label>Brief (what should it say?)</label><input value={brief} onChange={e=>setBrief(e.target.value)} placeholder="e.g. Diwali offer, 20% off annual plans, ends Sunday"/></div>
      </div>
      <button className="button cyan" style={{marginTop:14}} disabled={drafting} onClick={draftWithAI}><Sparkles size={15}/> {drafting?'Drafting...':'Draft with AI'}</button>
    </div>
    <div className="grid layout-2">
      <div className="card">
        <div className="card-title">2 · Edit & design</div>
        <div className="form-grid">
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Template</label><select value={template.id} onChange={e=>{setTemplate(FLYER_TEMPLATES.find(t=>t.id===e.target.value)!);setCanvasKey(k=>k+1)}}>{FLYER_TEMPLATES.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Headline</label><input value={headline} onChange={e=>setHeadline(e.target.value)} /></div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Subline</label><input value={subline} onChange={e=>setSubline(e.target.value)} /></div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Footer / contact</label><input value={footer} onChange={e=>setFooter(e.target.value)} /></div>
        </div>
        <button className="button primary full" style={{marginTop:16}} onClick={download}><Download size={15}/> Download PNG</button>
        <p className="muted" style={{fontSize:11,marginTop:12,lineHeight:1.6}}>Your Bhajrang Fitness logo is now applied automatically on every template.</p>
        <div className="card-title" style={{marginTop:22}}>3 · Send<span>Once you're happy with it</span></div>
        <button className="button ghost full" style={{marginTop:4}} disabled={posting} onClick={postAsNotice}><Bell size={15}/> {posting?'Posting...':'Post as notice in every Warrior app'}</button>
        <button className="button ghost full" style={{marginTop:8}} onClick={shareOnWhatsApp}><MessageSquare size={15}/> Share text via WhatsApp</button>
        <p className="muted" style={{fontSize:11,marginTop:10,lineHeight:1.6}}>WhatsApp share sends the text only — download the PNG above first if you want to attach the poster image to the chat.</p>
      </div>
      <div className="card" style={{display:'flex',alignItems:'center',justifyContent:'center'}}>
        <canvas key={canvasKey} id="flyer-canvas" ref={canvasRef} style={{width:'100%',maxWidth:360,borderRadius:12,boxShadow:'0 8px 30px rgba(0,0,0,.4)'}} />
      </div>
    </div>
  </>;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(' '); let line = ''; let curY = y;
  for (const word of words) { const test = line + word + ' '; if (ctx.measureText(test).width > maxWidth && line) { ctx.fillText(line.trim(), x, curY); line = word + ' '; curY += lineHeight; } else line = test; }
  ctx.fillText(line.trim(), x, curY);
}

function isBirthdaySoon(dob: string | null, withinDays: number): boolean {
  if (!dob) return false;
  const d = new Date(dob); if (isNaN(d.getTime())) return false;
  const today = new Date(); const next = new Date(today.getFullYear(), d.getMonth(), d.getDate());
  if (next < new Date(today.getFullYear(), today.getMonth(), today.getDate())) next.setFullYear(today.getFullYear() + 1);
  const diff = Math.ceil((next.getTime() - today.getTime()) / 86400000);
  return diff >= 0 && diff <= withinDays;
}

/** "🎂 12 Mar · turns 28 · in 3 days" — shown under a member's name so staff see the exact date. */
function birthdayLabel(dob: string | null | undefined): string {
  if (!dob) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob); if (!m) return '';
  const y = +m[1], mo = +m[2] - 1, da = +m[3];
  const today = new Date(); const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let next = new Date(t0.getFullYear(), mo, da); if (next < t0) next = new Date(t0.getFullYear() + 1, mo, da);
  const diff = Math.round((next.getTime() - t0.getTime()) / 86400000);
  const when = diff === 0 ? 'today 🎉' : diff === 1 ? 'tomorrow' : `in ${diff} days`;
  const turns = next.getFullYear() - y;
  const pretty = new Date(2000, mo, da).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `🎂 ${pretty} ${y} · turns ${turns} · ${when}`;
}

function ManualAttendance({ members, attendance, notify, onRefresh }: { members: Member[]; attendance: AttendanceLog[]; notify: (m: string) => void; onRefresh: () => void }) {
  const [q, setQ] = useState('');
  const filtered = q ? members.filter(m => (m.name || '').toLowerCase().includes(q.toLowerCase()) || m.member_id.toLowerCase().includes(q.toLowerCase()) || m.phone.includes(q)) : [];
  const today = new Date().toDateString();
  const todays = attendance.filter(x => x.punch_in_time && new Date(x.punch_in_time).toDateString() === today);
  const mark = async (m: Member) => {
    const existing = todays.find(x => x.member_id === m.member_id && !x.punch_out_time);
    if (existing) { await supabase.rpc('admin_attendance_check_out', { p_passcode: adminPass(), p_id: existing.id }); notify(`${m.name || m.member_id} checked out.`); }
    else { await supabase.rpc('admin_attendance_check_in', { p_passcode: adminPass(), p_member_id: m.member_id }); notify(`${m.name || m.member_id} marked present.`); }
    onRefresh();
  };
  return <><div className="page-head"><div><p className="eyebrow">Reception</p><h1 className="title">Manual Attendance</h1><p className="sub">For members who arrive without their QR pass or kiosk access — mark them in by hand.</p></div></div>
    <div className="card"><div style={{position:'relative',marginBottom:16}}><Search size={14} color="#728297" style={{position:'absolute',left:12,top:12}}/><input className="search" style={{paddingLeft:34,width:'100%'}} placeholder="Search by name, ID, or phone" value={q} onChange={e=>setQ(e.target.value)}/></div>
      {q && (filtered.length ? <div className="activity">{filtered.map(m => { const inToday = todays.find(x=>x.member_id===m.member_id&&!x.punch_out_time); return <div className="activity-item" key={m.member_id}><div className="activity-icon"><Users size={15}/></div><div className="activity-copy"><b>{m.name||m.member_id}</b><small>{m.member_id} · {m.phone}</small></div><button className={inToday?'button ghost':'button primary'} onClick={()=>mark(m)}><UserCheck size={14}/> {inToday?'Mark out':'Mark present'}</button></div>; })}</div> : <div className="empty">No matching warriors.</div>)}
    </div>
    <div className="card" style={{marginTop:20}}><div className="card-title">Today's attendance <span>{todays.length} check-ins</span></div>{todays.length?<div className="activity">{todays.slice(0,15).map(x=><div className="activity-item" key={x.id}><div className="activity-icon"><UserCheck size={15}/></div><div className="activity-copy"><b>{x.member_id}</b><small>{x.punch_in_time?new Date(x.punch_in_time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):''}</small></div><span className={x.punch_out_time?'pill':'pill gold'} style={{marginLeft:'auto'}}>{x.punch_out_time?'OUT':'IN'}</span></div>)}</div>:<div className="empty">No check-ins yet today.</div>}</div>
  </>;
}

function pingTelegram(message: string) { void supabase.functions.invoke('notify-telegram', { body: { message, passcode: adminPass() } }).catch(() => {}); }
function sendCloudEmail(to: string, toName: string, subject: string, text: string) { if (!to) return; void supabase.functions.invoke('send-email', { body: { to, toName, subject, text, passcode: adminPass() } }).catch(() => {}); }
function sendPush(title: string, message: string, memberId?: string, url?: string) { void supabase.functions.invoke('send-push', { body: { member_id: memberId, title, message, url, passcode: adminPass() } }).catch(() => {}); }
function enablePushForMember(memberId: string) {
  const w = window as unknown as { OneSignalDeferred?: Array<(os: { Notifications: { requestPermission: () => Promise<void> }; login: (id: string) => Promise<void> }) => Promise<void>> };
  w.OneSignalDeferred = w.OneSignalDeferred || [];
  w.OneSignalDeferred.push(async (OneSignal) => { await OneSignal.Notifications.requestPermission(); await OneSignal.login(memberId); });
}

function JoinMember({ passcode, notify, onRefresh }: { passcode: string; notify: (m: string) => void; onRefresh: () => void }) {
  const { packages, loading: packagesLoading } = usePackages();
  const [form, setForm] = useState({ name: '', phone: '', email: '', dob: '', gender: 'Male', package: '', amount: '', months: '1' });
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ memberId: string; passcode: string; name: string; email: string } | null>(null);
  const [invoiceMsg, setInvoiceMsg] = useState(''); const [invoiceRes, setInvoiceRes] = useState<InvoiceResult | null>(null); const [invoiceBusy, setInvoiceBusy] = useState(false);
  useEffect(() => { if (!form.package && packages.length) { const p = packages[0]; setForm(f => ({ ...f, package: p.name, amount: String(p.price), months: String(p.duration_months) })); } }, [packages, form.package]);
  const update = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({ ...f, [key]: e.target.value }));
  const pickPackage = (name: string) => { const p = packages.find(x => x.name === name); setForm(f => ({ ...f, package: name, amount: p ? String(p.price) : f.amount, months: p ? String(p.duration_months) : f.months })); };
  const deliverInvoice = async (memberId: string, memberPasscode: string | undefined, email: string) => {
    setInvoiceBusy(true);
    const res = await sendInvoice({ passcode, kind: 'registration', memberId, memberPasscode, email: email || undefined });
    setInvoiceBusy(false); setInvoiceRes(res); setInvoiceMsg(invoiceStatus(res));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true);
    const { data, error } = await supabase.rpc('walkin_join_member', {
      p_passcode: passcode, p_name: form.name, p_phone: form.phone, p_dob: form.dob || '', p_gender: form.gender,
      p_package: form.package, p_amount: Number(form.amount), p_months: Number(form.months || 1),
    });
    setSaving(false);
    if (error || !data) { notify(error?.message || 'Could not create member. Check the phone number.'); return; }
    const memberId = (data as { member_id: string; passcode: string }).member_id;
    const memberPasscode = (data as { member_id: string; passcode: string }).passcode;
    setCreated({ memberId, passcode: memberPasscode, name: form.name, email: form.email.trim() }); notify(`${form.name} joined RBF.`);
    setInvoiceRes(null); setInvoiceMsg('Sending invoice…'); void deliverInvoice(memberId, memberPasscode, form.email.trim()); pingTelegram(`🆕 New member joined: ${form.name} (${memberId}) — ${form.package} package.`); onRefresh();
    const p0 = packages[0]; setForm({ name: '', phone: '', email: '', dob: '', gender: 'Male', package: p0?.name || '', amount: p0 ? String(p0.price) : '', months: p0 ? String(p0.duration_months) : '1' });
  };
  return <><div className="page-head"><div><p className="eyebrow">Reception</p><h1 className="title">New Member / Walk-in Join</h1><p className="sub">For someone joining in person right now — creates their Warrior ID and vault instantly.</p></div></div>
    <div className="grid layout-2">
      <div className="card"><div className="card-title">Member details</div>
        <form onSubmit={submit} className="form-grid">
          <div className="field"><label>Full name</label><input required value={form.name} onChange={update('name')} /></div>
          <div className="field"><label>Phone</label><input required value={form.phone} onChange={update('phone')} /></div>
          <div className="field"><label>Email <span className="muted" style={{fontSize:11}}>(for the invoice PDF)</span></label><input type="email" inputMode="email" autoComplete="off" value={form.email} onChange={update('email')} placeholder="optional" /></div>
          <div className="field"><label>Date of birth</label><input type="date" value={form.dob} onChange={update('dob')} /></div>
          <div className="field"><label>Gender</label><select value={form.gender} onChange={update('gender')}><option>Male</option><option>Female</option><option>Other</option></select></div>
          <div className="field"><label>Package</label><PackagePicker packages={packages} value={form.package} onChange={pickPackage} disabled={packagesLoading} /></div>
          <div className="field"><label>Duration (months)</label><input type="number" value={form.months} onChange={update('months')} /></div>
          <div className="field"><label>Amount paid (₹)</label><input type="number" value={form.amount} onChange={update('amount')} /></div>
          <button className="button primary full" disabled={saving||!form.package} style={{gridColumn:'1 / -1'}}><UserPlus size={15}/> {saving?'Creating vault...':'Join & create Warrior ID'}</button>
        </form>
      </div>
      <div className="card">{created ? <><div className="card-title">Welcome kit <span>Give this to the member</span></div><div style={{textAlign:'center',padding:'20px 0'}}><QRCodeSVG value={created.memberId} size={160}/></div><div style={{display:'flex',justifyContent:'space-between',fontSize:14,marginTop:10}}><span className="muted">Warrior ID</span><b>{created.memberId}</b></div><div style={{display:'flex',justifyContent:'space-between',fontSize:14,marginTop:6}}><span className="muted">Passcode</span><b>{created.passcode}</b></div><p className="sub" style={{marginTop:16}}>They can log in at <code>/warrior</code> with these details.</p>
        <div style={{marginTop:14,padding:12,border:'1px solid var(--line)',borderRadius:10,fontSize:13}}>
          <div className="muted" style={{fontSize:11,textTransform:'uppercase',letterSpacing:1,marginBottom:6}}>Invoice PDF</div>
          <div>{invoiceMsg}</div>
          <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>
            <button type="button" className="button ghost" disabled={invoiceBusy||!invoiceRes?.pdf_base64} onClick={()=>invoiceRes&&downloadInvoicePdf(invoiceRes)}>Download PDF</button>
            <button type="button" className="button ghost" disabled={invoiceBusy} onClick={()=>{ const e=window.prompt('Email address to send the invoice to', created.email||''); if(e===null) return; setInvoiceMsg('Sending invoice…'); void deliverInvoice(created.memberId, created.passcode, e.trim()); }}>{invoiceBusy?'Sending…':'Send / resend by email'}</button>
          </div></div></> : <div className="empty"><UserPlus size={24} style={{marginBottom:10}}/><br/>New member's ID and QR pass will appear here after joining.</div>}</div>
    </div>
  </>;
}

function Reminders({ members, billing, notify }: { members: Member[]; billing: Billing[]; notify: (m: string) => void }) {
  const renewals = members.filter(m => { const d = daysLeft(m.expiry_date); return d > 0 && d <= 14; }).sort((a, b) => daysLeft(a.expiry_date) - daysLeft(b.expiry_date));
  const birthdays = members.filter(m => isBirthdaySoon(m.dob, 7));
  const dues = billing.filter(x => (x.due ?? 0) > 0);
  const dueName = (id: string | null) => members.find(m => m.member_id === id)?.name || id || 'Member';
  const duePhone = (id: string | null) => members.find(m => m.member_id === id)?.phone || '';
  const waLink = (phone: string, text: string) => { const digits = phone.replace(/\D/g, ''); const withCountry = digits.length === 10 ? `91${digits}` : digits; return `https://wa.me/${withCountry}?text=${encodeURIComponent(text)}`; };
  const smsLink = (phone: string, text: string) => `sms:${phone.replace(/\D/g, '')}?body=${encodeURIComponent(text)}`;
  const mailLink = (email: string, subject: string, text: string) => `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  const dueDob = (id: string | null) => members.find(m => m.member_id === id)?.dob || '';
  const dueEmail = (id: string | null) => members.find(m => m.member_id === id)?.email || '';
  const copy = (text: string, label: string) => { navigator.clipboard?.writeText(text); notify(`${label} copied — paste it anywhere.`); };
  const sendCloud = async (kind: 'renewal' | 'birthday' | 'due', phone: string, params: string[]) => {
    if (!phone) return;
    try {
      const { data } = await supabase.functions.invoke('send-whatsapp', { body: { to: phone, kind, params, passcode: adminPass() } });
      if (data?.configured === false) { notify('WhatsApp Cloud API not set up yet — use the green button for a manual send instead.'); return; }
      if (data?.ok) { notify('Sent automatically via WhatsApp Cloud API.'); return; }
      notify('WhatsApp Cloud API rejected the send — check the template is approved in Meta Business.');
    } catch { notify('Could not reach the WhatsApp send function.'); }
  };
  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);
  const runTest = async () => {
    if (!testPhone.trim()) { notify('Enter a phone number to test.'); return; }
    setTesting(true);
    try {
      const { data } = await supabase.functions.invoke('send-whatsapp', { body: { to: testPhone, kind: 'test', params: [], passcode: adminPass() } });
      if (data?.configured === false) notify('Secrets not set yet — add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Supabase first.');
      else if (data?.ok) notify('Test message sent — check WhatsApp on that number.');
      else notify(`Test failed: ${data?.data?.error?.message || data?.error || 'see function logs for details'}.`);
    } catch { notify('Could not reach the WhatsApp send function.'); }
    setTesting(false);
  };
  return <><div className="page-head"><div><p className="eyebrow">Reception follow-ups</p><h1 className="title">Due & Birthday Reminders</h1><p className="sub">WhatsApp, SMS (your own SIM balance), and email — all one-tap, all free, no messaging subscription.</p></div></div>
    <div className="card" style={{ marginBottom: 20 }}><div className="card-title">WhatsApp Cloud API connection test</div>
      <p className="sub" style={{ margin: '0 0 10px' }}>Sends Meta's default test template (no approval needed) to confirm your token and phone number ID are wired up correctly.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <input value={testPhone} onChange={e => setTestPhone(e.target.value)} placeholder="10-digit phone to test" style={{ flex: 1 }} />
        <button className="button primary" disabled={testing} onClick={runTest}><Bell size={14} /> {testing ? 'Sending...' : 'Send test'}</button>
      </div>
    </div>
    <WaterTracker notify={notify} storageKey="bf_water_staff"/>
    <div className="grid layout-2">
      <div className="card"><div className="card-title">Renewals due soon <span>{renewals.length}</span></div>
        {renewals.length ? <div className="activity">{renewals.map(m => { const msg=`Hi ${m.name||'there'}, your Bhajrang Fitness membership expires on ${m.expiry_date}. Renew soon to keep your streak going! 💪`; return <div className="activity-item" key={m.member_id}><div className="activity-icon"><Clock3 size={15}/></div><div className="activity-copy"><b>{m.name||m.member_id}</b><small>{m.phone} · expires in {daysLeft(m.expiry_date)}d ({m.expiry_date})</small>{m.dob&&<small style={{display:'block',color:'var(--gold)'}}>{birthdayLabel(m.dob)}</small>}</div><div style={{display:'flex',gap:6}}>{m.phone&&<a className="button cyan" style={{padding:'6px 8px'}} title="WhatsApp" href={waLink(m.phone,msg)} target="_blank" rel="noreferrer"><Smartphone size={13}/></a>}{m.phone&&<a className="button ghost" style={{padding:'6px 8px'}} title="SMS (your SIM)" href={smsLink(m.phone,msg)}><MessageSquare size={13}/></a>}{m.email&&<a className="button ghost" style={{padding:'6px 8px'}} title="Email" href={mailLink(m.email,'Membership renewal — Bhajrang Fitness',msg)}><Mail size={13}/></a>}{m.phone&&<button className="button ghost" style={{padding:'6px 8px'}} title="Send automatically via WhatsApp Cloud API" onClick={()=>sendCloud('renewal',m.phone,[m.name||'there',m.expiry_date||''])}><Bell size={13}/></button>}<button className="button ghost" style={{padding:'6px 8px'}} title="Push notification (if they've enabled it in their app)" onClick={()=>{sendPush('Membership renewal',msg,m.member_id);notify('Push sent (delivers only if they enabled notifications).')}}><Radio size={13}/></button><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>copy(msg,'Renewal message')}><FileText size={13}/></button></div></div>; })}</div> : <div className="empty">No renewals due in the next two weeks.</div>}
      </div>
      <div className="card"><div className="card-title">Birthdays this week <span>{birthdays.length}</span></div>
        {birthdays.length ? <div className="activity">{birthdays.map(m => { const msg=`Happy Birthday ${m.name||''}! 🎉 Team Bhajrang Fitness wishes you a strong and healthy year ahead. See you at the gym!`; return <div className="activity-item" key={m.member_id}><div className="activity-icon"><Sparkles size={15}/></div><div className="activity-copy"><b>{m.name||m.member_id}</b><small>{m.phone}</small><small style={{display:'block',color:'var(--gold)'}}>{birthdayLabel(m.dob)}</small></div><div style={{display:'flex',gap:6}}>{m.phone&&<a className="button cyan" style={{padding:'6px 8px'}} title="WhatsApp" href={waLink(m.phone,msg)} target="_blank" rel="noreferrer"><Smartphone size={13}/></a>}{m.phone&&<a className="button ghost" style={{padding:'6px 8px'}} title="SMS (your SIM)" href={smsLink(m.phone,msg)}><MessageSquare size={13}/></a>}{m.email&&<a className="button ghost" style={{padding:'6px 8px'}} title="Email" href={mailLink(m.email,'Happy Birthday from Bhajrang Fitness!',msg)}><Mail size={13}/></a>}{m.phone&&<button className="button ghost" style={{padding:'6px 8px'}} title="Send automatically via WhatsApp Cloud API" onClick={()=>sendCloud('birthday',m.phone,[m.name||'there'])}><Bell size={13}/></button>}<button className="button ghost" style={{padding:'6px 8px'}} title="Push notification (if they've enabled it in their app)" onClick={()=>{sendPush('Happy Birthday! 🎉',msg,m.member_id);notify('Push sent (delivers only if they enabled notifications).')}}><Radio size={13}/></button><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>copy(msg,'Birthday message')}><FileText size={13}/></button></div></div>; })}</div> : <div className="empty">No birthdays in the next 7 days.</div>}
      </div>
      <div className="card" style={{gridColumn:'1 / -1'}}><div className="card-title">Payment follow-ups <span>{dues.length}</span></div>
        {dues.length ? <div className="activity">{dues.map(x => { const phone=duePhone(x.member_id); const email=dueEmail(x.member_id); const msg=`Hi ${dueName(x.member_id)}, a friendly reminder that ${money(x.due)} is pending on your Bhajrang Fitness account. Please clear it at your convenience. Thank you!`; return <div className="activity-item" key={x.id}><div className="activity-icon"><CircleDollarSign size={15}/></div><div className="activity-copy"><b>{dueName(x.member_id)}</b><small>{money(x.due)} outstanding</small>{dueDob(x.member_id)&&<small style={{display:'block',color:'var(--gold)'}}>{birthdayLabel(dueDob(x.member_id))}</small>}</div><div style={{display:'flex',gap:6}}>{phone&&<a className="button cyan" style={{padding:'6px 8px'}} title="WhatsApp" href={waLink(phone,msg)} target="_blank" rel="noreferrer"><Smartphone size={13}/></a>}{phone&&<a className="button ghost" style={{padding:'6px 8px'}} title="SMS (your SIM)" href={smsLink(phone,msg)}><MessageSquare size={13}/></a>}{email&&<a className="button ghost" style={{padding:'6px 8px'}} title="Email" href={mailLink(email,'Payment due — Bhajrang Fitness',msg)}><Mail size={13}/></a>}{phone&&<button className="button ghost" style={{padding:'6px 8px'}} title="Send automatically via WhatsApp Cloud API" onClick={()=>sendCloud('due',phone,[dueName(x.member_id),money(x.due)])}><Bell size={13}/></button>}<button className="button ghost" style={{padding:'6px 8px'}} title="Push notification (if they've enabled it in their app)" onClick={()=>{sendPush('Payment due',msg,x.member_id ?? undefined);notify('Push sent (delivers only if they enabled notifications).')}}><Radio size={13}/></button><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>copy(msg,'Due reminder')}><FileText size={13}/></button></div></div>; })}</div> : <div className="empty">No outstanding dues.</div>}
      </div>
    </div>
  </>;
}

function StoreInventory({ notify }: { notify: (m: string) => void }) {
  const [items, setItems] = useState<Inventory[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ item_name: '', category: 'Supplement', quantity: '0', reorder_level: '5', unit_price: '0' });
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => { setLoading(true); const { data } = await supabase.rpc('admin_inventory_list', { p_passcode: adminPass() }); setItems((data as Inventory[]) ?? []); setLoading(false); }, []);
  useEffect(() => { void load(); }, [load]);
  const add = async (e: FormEvent) => {
    e.preventDefault(); if (!form.item_name.trim()) { notify('Add an item name first.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('admin_inventory_add', { p_passcode: adminPass(), p_item_name: form.item_name, p_category: form.category, p_quantity: Number(form.quantity), p_reorder_level: Number(form.reorder_level), p_unit_price: Number(form.unit_price) });
    setSaving(false);
    if (error) { notify('Could not add item.'); return; }
    setForm({ item_name: '', category: form.category, quantity: '0', reorder_level: '5', unit_price: '0' }); notify(`${form.item_name} added to inventory.`); void load();
  };
  const adjust = async (item: Inventory, delta: number) => { const next = Math.max(0, item.quantity + delta); await supabase.rpc('admin_inventory_set_quantity', { p_passcode: adminPass(), p_id: item.id, p_quantity: next }); void load(); };
  const remove = async (item: Inventory) => { await supabase.rpc('admin_inventory_delete', { p_passcode: adminPass(), p_id: item.id }); notify(`${item.item_name} removed.`); void load(); };
  const lowStock = items.filter(i => i.quantity <= i.reorder_level);
  return <>
    <div className="page-head"><div><p className="eyebrow">Gym store</p><h1 className="title">Inventory Tracking</h1><p className="sub">Supplements, gear, and accessories — stock levels update instantly.</p></div></div>
    <div className="grid stats">
      <Stat icon={Dumbbell} label="Items tracked" value={items.length} foot="Distinct products" color="var(--cyan)" />
      <Stat icon={Bell} label="Low stock" value={lowStock.length} foot="At or below reorder level" color="var(--red)" />
      <Stat icon={Wallet} label="Units on hand" value={items.reduce((s, i) => s + i.quantity, 0)} foot="Total quantity" color="var(--gold)" />
    </div>
    <div className="grid layout-2" style={{marginTop:20}}>
      <div className="card"><div className="card-title">Add item</div>
        <form onSubmit={add} className="form-grid">
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Item name</label><input required value={form.item_name} onChange={e=>setForm(f=>({...f,item_name:e.target.value}))} placeholder="e.g. Whey Protein 1kg" /></div>
          <div className="field"><label>Category</label><select value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value}))}><option>Supplement</option><option>Apparel</option><option>Equipment</option><option>Accessory</option><option>Beverage</option></select></div>
          <div className="field"><label>Unit price (₹)</label><input type="number" value={form.unit_price} onChange={e=>setForm(f=>({...f,unit_price:e.target.value}))} /></div>
          <div className="field"><label>Starting quantity</label><input type="number" value={form.quantity} onChange={e=>setForm(f=>({...f,quantity:e.target.value}))} /></div>
          <div className="field"><label>Reorder level</label><input type="number" value={form.reorder_level} onChange={e=>setForm(f=>({...f,reorder_level:e.target.value}))} /></div>
          <button className="button primary full" disabled={saving} style={{gridColumn:'1 / -1'}}><Dumbbell size={15}/> {saving?'Saving...':'Add to inventory'}</button>
        </form>
      </div>
      <div className="card"><div className="card-title">Stock <span>{items.length} items</span></div>
        {loading ? <div className="empty">Loading...</div> : items.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Item</th><th>Category</th><th>Qty</th><th>Price</th><th></th></tr></thead><tbody>{items.map(i => <tr key={i.id}><td><b>{i.item_name}</b>{i.quantity<=i.reorder_level&&<div className="muted" style={{color:'var(--red)'}}>Low stock</div>}</td><td>{i.category}</td><td>{i.quantity}</td><td>{money(i.unit_price)}</td><td style={{display:'flex',gap:4}}><button className="button ghost" style={{padding:'5px 8px'}} onClick={()=>adjust(i,-1)}>−</button><button className="button ghost" style={{padding:'5px 8px'}} onClick={()=>adjust(i,1)}>+</button><button className="button ghost" style={{padding:'5px 8px'}} onClick={()=>remove(i)}><Trash2 size={13}/></button></td></tr>)}</tbody></table></div> : <div className="empty">No inventory yet.</div>}
      </div>
    </div>
  </>;
}

function Leads({ passcode, notify }: { passcode: string; notify: (m: string) => void }) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [lapsed, setLapsed] = useState<LapsedMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [showLapsed, setShowLapsed] = useState(false);
  const [form, setForm] = useState({ id: null as string | null, name: '', phone: '', source: 'Enquiry', notes: '' });
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const [l, m] = await Promise.all([
      supabase.rpc('admin_list_leads', { p_passcode: passcode }),
      supabase.rpc('admin_list_lapsed_members', { p_passcode: passcode }),
    ]);
    setLeads((l.data as Lead[]) ?? []); setLapsed((m.data as LapsedMember[]) ?? []); setLoading(false);
  }, [passcode]);
  useEffect(() => { void load(); }, [load]);
  const resetForm = () => setForm({ id: null, name: '', phone: '', source: 'Enquiry', notes: '' });
  const edit = (l: Lead) => setForm({ id: l.id, name: l.name ?? '', phone: l.phone, source: l.source, notes: l.notes ?? '' });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.phone.trim()) { notify('A phone number is required.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('admin_upsert_lead', { p_passcode: passcode, p_id: form.id, p_name: form.name || null, p_phone: form.phone, p_source: form.source, p_notes: form.notes || null });
    setSaving(false);
    if (error) { notify('Could not save that lead.'); return; }
    notify(form.id ? 'Lead updated.' : 'Lead added.'); resetForm(); void load();
  };
  const remove = async (l: Lead) => {
    const { error } = await supabase.rpc('admin_delete_lead', { p_passcode: passcode, p_id: l.id });
    if (error) { notify('Could not remove that lead.'); return; }
    notify('Lead removed.'); void load();
  };
  const addLapsedAsLead = async (m: LapsedMember) => {
    const { error } = await supabase.rpc('admin_upsert_lead', { p_passcode: passcode, p_id: null, p_name: m.name, p_phone: m.phone ?? '', p_source: 'Lapsed member', p_notes: `Was member ${m.member_id}, expired ${m.expiry_date ?? '—'}.` });
    if (error) { notify('Could not add to leads.'); return; }
    notify(`${m.name ?? m.member_id} added to leads.`); void load();
  };
  return <>
    <div className="page-head"><div><p className="eyebrow">Owner outreach</p><h1 className="title">Leads & Recovery</h1><p className="sub">Old enquiries, walk-ins who never joined, and members worth winning back — separate from your active roster.</p></div></div>
    <div className="grid stats">
      <Stat icon={Search} label="Open leads" value={leads.length} foot="In your outreach list" color="var(--cyan)" />
      <Stat icon={Clock3} label="Lapsed 180+ days" value={lapsed.length} foot="Members worth recontacting" color="var(--gold)" />
    </div>
    <div className="grid layout-2" style={{ marginTop: 20 }}>
      <div className="card"><div className="card-title">{form.id ? 'Edit lead' : 'Add a lead'}</div>
        <form onSubmit={save} className="form-grid">
          <div className="field"><label>Name</label><input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Optional" /></div>
          <div className="field"><label>Phone</label><input required value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="10-digit mobile" /></div>
          <div className="field"><label>Source</label><select value={form.source} onChange={e => setForm(f => ({ ...f, source: e.target.value }))}><option>Enquiry</option><option>Walk-in</option><option>Referral</option><option>Social media</option><option>Lapsed member</option><option>Other</option></select></div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label>Notes</label><textarea rows={3} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="What they were interested in, when to call back..." /></div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
            <button className="button primary full" disabled={saving} style={{ flex: 1 }}><UserPlus size={15} /> {saving ? 'Saving...' : form.id ? 'Save changes' : 'Add lead'}</button>
            {form.id && <button type="button" className="button ghost" onClick={resetForm}>Cancel</button>}
          </div>
        </form>
      </div>
      <div className="card"><div className="card-title">Leads <span>{leads.length}</span></div>
        {loading ? <div className="empty">Loading...</div> : leads.length ? <div className="activity">{leads.map(l => <div className="activity-item" key={l.id}><div className="activity-icon"><Search size={15} /></div><div className="activity-copy" style={{ flex: 1 }}><b>{l.name || l.phone}</b><small>{l.phone} · {l.source}{l.last_contacted ? ` · last contacted ${l.last_contacted}` : ''}</small>{l.notes && <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{l.notes}</div>}</div><div style={{ display: 'flex', gap: 4 }}><button className="button ghost" style={{ padding: '5px 8px' }} onClick={() => edit(l)}><Settings size={13} /></button><button className="button ghost" style={{ padding: '5px 8px' }} onClick={() => remove(l)}><Trash2 size={13} /></button></div></div>)}</div> : <div className="empty">No leads yet.</div>}
      </div>
    </div>
    <div className="card" style={{ marginTop: 20 }}>
      <div className="card-title" style={{ cursor: 'pointer' }} onClick={() => setShowLapsed(v => !v)}>Lapsed members <span>{lapsed.length} · {showLapsed ? 'Hide' : 'Show'}</span></div>
      {showLapsed && (lapsed.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Member</th><th>Phone</th><th>Expired</th><th></th></tr></thead><tbody>{lapsed.map(m => <tr key={m.member_id}><td><b>{m.name || m.member_id}</b><div className="muted" style={{ fontSize: 11 }}>{m.member_id}</div></td><td>{m.phone || '—'}</td><td>{m.expiry_date || '—'}</td><td><button className="button ghost" style={{ padding: '5px 8px', fontSize: 12 }} onClick={() => addLapsedAsLead(m)}><UserPlus size={13} /> Add to leads</button></td></tr>)}</tbody></table></div> : <div className="empty">No one lapsed 180+ days — good retention.</div>)}
    </div>
  </>;
}

const TIER_LABEL: Record<string, string> = { basic: 'Basic (Normal package)', pt: 'PT (Personal training)', prep: 'Prep (Athletes & bodybuilders)' };
const WEIGHT_DIRECTIONS = ['Bodyweight', 'Increase', 'Decrease', 'Maintain'];

async function uploadWorkoutGif(file: File): Promise<string | null> {
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${file.name.replace(/[^a-zA-Z0-9.]/g, '_')}`;
  const { error } = await supabase.storage.from('workout-gifs').upload(path, file, { contentType: file.type });
  if (error) return null;
  return supabase.storage.from('workout-gifs').getPublicUrl(path).data.publicUrl;
}

function WorkoutHubShared({ passcode, allowedTiers, members, notify }: { passcode: string; allowedTiers: ('basic' | 'pt' | 'prep')[]; members: Member[]; notify: (m: string) => void }) {
  const isOwner = allowedTiers.length > 1;
  const [sub, setSub] = useState<'library' | 'templates' | 'plans' | 'assign'>(isOwner ? 'library' : 'templates');
  const [tier, setTier] = useState<'basic' | 'pt' | 'prep'>(allowedTiers[0]);
  const [pickerExercises, setPickerExercises] = useState<WorkoutExerciseRow[]>([]);
  const [libraryExercises, setLibraryExercises] = useState<WorkoutExerciseRow[]>([]);
  const [templates, setTemplates] = useState<DayTemplateRow[]>([]);
  const [plans, setPlans] = useState<WorkoutPlanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const loadPicker = useCallback(async () => {
    const { data } = await supabase.rpc('exercise_picker_list', { p_passcode: passcode });
    setPickerExercises((data as WorkoutExerciseRow[]) ?? []);
  }, [passcode]);
  const loadLibrary = useCallback(async () => {
    if (!isOwner) return;
    const { data } = await supabase.rpc('admin_list_exercises', { p_passcode: passcode });
    setLibraryExercises((data as WorkoutExerciseRow[]) ?? []);
  }, [passcode, isOwner]);
  const loadTemplates = useCallback(async () => {
    const { data } = await supabase.rpc('list_day_templates', { p_passcode: passcode });
    setTemplates((data as DayTemplateRow[]) ?? []);
  }, [passcode]);
  const loadPlans = useCallback(async () => {
    const { data } = await supabase.rpc('admin_list_workout_plans', { p_passcode: passcode });
    setPlans((data as WorkoutPlanRow[]) ?? []);
  }, [passcode]);
  useEffect(() => { setLoading(true); void Promise.all([loadPicker(), loadLibrary(), loadTemplates(), loadPlans()]).then(() => setLoading(false)); }, [loadPicker, loadLibrary, loadTemplates, loadPlans]);
  const plansForTier = plans.filter(p => p.tier === tier);
  const tabs = isOwner ? (['library', 'templates', 'plans', 'assign'] as const) : (['templates', 'plans', 'assign'] as const);
  const tabLabel = { library: 'Exercise library', templates: 'Day templates', plans: 'Plan builder', assign: 'Assign to student' };

  return <>
    <div className="page-head"><div><p className="eyebrow">{isOwner ? 'Owner control' : 'Staff control'}</p><h1 className="title">Workout Plan Hub</h1><p className="sub">Exercise library with GIF guidance, day-by-day plan builder, and student assignment.</p></div></div>
    <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
      {tabs.map(s => <button key={s} className={sub === s ? 'button primary' : 'button ghost'} style={{ fontSize: 12 }} onClick={() => setSub(s)}>{tabLabel[s]}</button>)}
      {isOwner && <select value={tier} onChange={e => setTier(e.target.value as 'basic' | 'pt' | 'prep')} style={{ marginLeft: 'auto' }}>{allowedTiers.map(t => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}</select>}
    </div>
    {!isOwner && <p className="muted" style={{ fontSize: 12, marginTop: -10, marginBottom: 14 }}>The raw exercise library is owner-only. Day templates and the plan builder are shared here.</p>}
    {loading ? <div className="empty">Loading...</div> : <>
      {sub === 'library' && isOwner && <ExerciseLibrary passcode={passcode} exercises={libraryExercises} onRefresh={() => { void loadLibrary(); void loadPicker(); }} notify={notify} />}
      {sub === 'templates' && <TemplateLibrary templates={templates} exercises={pickerExercises} isOwner={isOwner} passcode={passcode} onRefresh={loadTemplates} notify={notify} />}
      {sub === 'plans' && <PlanBuilderPanel passcode={passcode} tier={tier} exercises={pickerExercises} plans={plansForTier} templates={templates} onRefresh={loadPlans} notify={notify} />}
      {sub === 'assign' && <AssignPanel passcode={passcode} tier={tier} plans={plansForTier} members={members} notify={notify} />}
    </>}
  </>;
}

function TemplateLibrary({ templates, exercises, isOwner, passcode, onRefresh, notify }: { templates: DayTemplateRow[]; exercises: WorkoutExerciseRow[]; isOwner: boolean; passcode: string; onRefresh: () => void; notify: (m: string) => void }) {
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const families = ['all', ...Array.from(new Set(templates.map(t => t.split_family)))];
  const shown = filter === 'all' ? templates : templates.filter(t => t.split_family === filter);
  const exName = (id: string) => exercises.find(e => e.id === id)?.name ?? '(exercise removed)';
  const remove = async (t: DayTemplateRow) => {
    if (!confirm(`Delete template "${t.name}"?`)) return;
    const { error } = await supabase.rpc('admin_delete_day_template', { p_passcode: passcode, p_id: t.id });
    if (error) { notify('Could not delete that template.'); return; }
    notify('Template deleted.'); onRefresh();
  };
  return <>
    <div style={{ marginBottom: 14 }}>
      <select value={filter} onChange={e => setFilter(e.target.value)} style={{ minWidth: 220 }}>
        {families.map(f => <option key={f} value={f}>{f === 'all' ? `All categories (${templates.length})` : f}</option>)}
      </select>
    </div>
    <p className="muted" style={{ fontSize: 12, marginBottom: 14 }}>Browse ready-made day blueprints here. To use one, open the Plan Builder, add a day, and tap "Start from a template" on that day.</p>
    <div className="grid" style={{ gap: 10 }}>
      {shown.map(t => <div className="card" key={t.id}>
        <div className="card-title" style={{ cursor: 'pointer' }} onClick={() => setExpanded(x => x === t.id ? null : t.id)}>
          {t.name}<span>{t.level}{t.day_position ? ` · ${t.day_position}` : ''}</span>
        </div>
        {t.description && <p className="sub" style={{ margin: '2px 0 8px' }}>{t.description}</p>}
        {expanded === t.id && <div className="activity">
          {t.exercises.map((e, i) => <div className="activity-item" key={i}><div className="activity-icon"><Dumbbell size={14} /></div><div className="activity-copy">{exName(e.exercise_id)}<small>{e.sets} sets × {e.reps} reps · {e.weight_direction}{e.rest_seconds ? ` · ${e.rest_seconds}s rest` : ''}{e.notes ? ` · ${e.notes}` : ''}</small></div></div>)}
          {isOwner && <button className="button ghost" style={{ marginTop: 8, fontSize: 12 }} onClick={() => remove(t)}><Trash2 size={13} /> Delete template</button>}
        </div>}
      </div>)}
      {shown.length === 0 && <div className="empty">No templates in this category.</div>}
    </div>
  </>;
}

function ExerciseLibrary({ passcode, exercises, onRefresh, notify }: { passcode: string; exercises: WorkoutExerciseRow[]; onRefresh: () => void; notify: (m: string) => void }) {
  const blank = { id: null as string | null, name: '', category: '', muscleGroup: '', equipment: '', gifUrl: '', instructions: '', postureTips: '' };
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const edit = (x: WorkoutExerciseRow) => setForm({ id: x.id, name: x.name, category: x.category ?? '', muscleGroup: x.muscle_group ?? '', equipment: x.equipment ?? '', gifUrl: x.gif_url ?? '', instructions: x.instructions ?? '', postureTips: x.posture_tips ?? '' });
  const onFile = async (f: File | null) => {
    if (!f) return;
    setUploading(true);
    const url = await uploadWorkoutGif(f);
    setUploading(false);
    if (!url) { notify('Upload failed.'); return; }
    setForm(x => ({ ...x, gifUrl: url })); notify('GIF uploaded.');
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { notify('Exercise name is required.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('admin_upsert_exercise', { p_passcode: passcode, p_id: form.id, p_name: form.name, p_tier: 'basic', p_category: form.category || null, p_muscle_group: form.muscleGroup || null, p_equipment: form.equipment || null, p_gif_url: form.gifUrl || null, p_instructions: form.instructions || null, p_posture_tips: form.postureTips || null });
    setSaving(false);
    if (error) { notify('Could not save that exercise.'); return; }
    notify(form.id ? 'Exercise updated.' : 'Exercise added to the library.'); setForm(blank); onRefresh();
  };
  const remove = async (x: WorkoutExerciseRow) => { const { error } = await supabase.rpc('admin_delete_exercise', { p_passcode: passcode, p_id: x.id }); if (error) { notify('Could not delete.'); return; } notify('Exercise removed.'); onRefresh(); };
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [importing, setImporting] = useState(false);
  const categories = Array.from(new Set(exercises.map(x => x.category).filter(Boolean))) as string[];
  const shown = exercises.filter(x => (catFilter === 'all' || x.category === catFilter) && (!search.trim() || x.name.toLowerCase().includes(search.trim().toLowerCase())));
  const onCsvFile = async (f: File | null) => {
    if (!f) return;
    setImporting(true);
    Papa.parse(f, {
      header: true, skipEmptyLines: true,
      complete: async (res) => {
        const rows = (res.data as Record<string, string>[]).map(r => ({
          name: r.name || r.Name || '', category: r.category || r.Category || '', muscle_group: r.muscle_group || r['Muscle Group'] || '',
          equipment: r.equipment || r.Equipment || '', gif_url: r.gif_url || r['GIF URL'] || r.gif || '', instructions: r.instructions || r.Instructions || '', posture_tips: r.posture_tips || r['Posture Tips'] || '',
        })).filter(r => r.name.trim());
        if (!rows.length) { setImporting(false); notify('No valid rows found in that file — need at least a "name" column.'); return; }
        const { data, error } = await supabase.rpc('admin_bulk_import_exercises', { p_passcode: passcode, p_rows: rows });
        setImporting(false);
        if (error) { notify('Import failed.'); return; }
        notify(`Imported ${data} exercise${data === 1 ? '' : 's'} (new rows added, existing names updated with any GIF/details you provided).`); onRefresh();
      },
      error: () => { setImporting(false); notify('Could not read that CSV file.'); },
    });
  };
  return <div className="grid layout-2">
    <div className="card"><div className="card-title">{form.id ? 'Edit exercise' : 'Add exercise'}</div>
      <form onSubmit={submit} className="form-grid">
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Name</label><input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Push Up" /></div>
        <div className="field"><label>Category</label><input value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} placeholder="Push / Pull / Legs / Core" /></div>
        <div className="field"><label>Muscle group</label><input value={form.muscleGroup} onChange={e => setForm(f => ({ ...f, muscleGroup: e.target.value }))} /></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Equipment</label><input value={form.equipment} onChange={e => setForm(f => ({ ...f, equipment: e.target.value }))} placeholder="Bodyweight / Dumbbell / Barbell / Machine" /></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Movement GIF</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input value={form.gifUrl} onChange={e => setForm(f => ({ ...f, gifUrl: e.target.value }))} placeholder="Paste a GIF URL, or upload one" style={{ flex: 1 }} />
            <label className="button ghost" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}><Upload size={14} /> {uploading ? 'Uploading...' : 'Upload'}<input type="file" accept="image/gif,image/webp,image/png,image/jpeg" style={{ display: 'none' }} onChange={e => onFile(e.target.files?.[0] ?? null)} /></label>
          </div>
          {form.gifUrl && <img src={form.gifUrl} alt="preview" style={{ marginTop: 8, maxHeight: 120, borderRadius: 8, border: '1px solid var(--border)' }} />}
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>How to perform (posture / form)</label><textarea rows={3} value={form.instructions} onChange={e => setForm(f => ({ ...f, instructions: e.target.value }))} /></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Posture correction tips</label><textarea rows={2} value={form.postureTips} onChange={e => setForm(f => ({ ...f, postureTips: e.target.value }))} placeholder="Common mistakes and how to fix them" /></div>
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
          <button className="button primary full" disabled={saving} style={{ flex: 1 }}><Dumbbell size={15} /> {saving ? 'Saving...' : form.id ? 'Save changes' : 'Add to library'}</button>
          {form.id && <button type="button" className="button ghost" onClick={() => setForm(blank)}>Cancel</button>}
        </div>
      </form>
      <div style={{ borderTop: '1px solid var(--border)', marginTop: 16, paddingTop: 14 }}>
        <div className="card-title" style={{ padding: 0, border: 'none' }}>Bulk import (CSV)</div>
        <p className="muted" style={{ fontSize: 12, margin: '4px 0 10px' }}>Columns: name (required), category, muscle_group, equipment, gif_url, instructions, posture_tips. New names are added; existing names get their GIF/details filled in without overwriting what's already there unless the new value is non-empty.</p>
        <label className="button ghost full" style={{ cursor: 'pointer', justifyContent: 'center' }}><Upload size={14} /> {importing ? 'Importing...' : 'Choose CSV file'}<input type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => onCsvFile(e.target.files?.[0] ?? null)} disabled={importing} /></label>
      </div>
    </div>
    <div className="card">
      <div className="card-title">Library <span>{exercises.length}</span></div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name..." style={{ flex: 1 }} />
        <select value={catFilter} onChange={e => setCatFilter(e.target.value)}><option value="all">All categories</option>{categories.map(c => <option key={c} value={c}>{c}</option>)}</select>
      </div>
      {shown.length ? <div className="activity" style={{ maxHeight: 520, overflowY: 'auto' }}>{shown.map(x => <div className="activity-item" key={x.id}>
        <ExerciseVisual url={x.gif_url} name={x.name} size={48} animate={false} />
        <div className="activity-copy" style={{ flex: 1 }}><b>{x.name}</b><small>{x.category}{x.muscle_group ? ` · ${x.muscle_group}` : ''}{x.equipment ? ` · ${x.equipment}` : ''}</small></div>
        <div style={{ display: 'flex', gap: 4 }}><button className="button ghost" style={{ padding: '5px 8px' }} onClick={() => edit(x)}><Settings size={13} /></button><button className="button ghost" style={{ padding: '5px 8px' }} onClick={() => remove(x)}><Trash2 size={13} /></button></div>
      </div>)}</div> : <div className="empty">{exercises.length ? 'No exercises match that search.' : 'No exercises in the library yet.'}</div>}
    </div>
  </div>;
}

function PlanBuilderPanel({ passcode, tier, exercises, plans, templates, onRefresh, notify }: { passcode: string; tier: 'basic' | 'pt' | 'prep'; exercises: WorkoutExerciseRow[]; plans: WorkoutPlanRow[]; templates: DayTemplateRow[]; onRefresh: () => void; notify: (m: string) => void }) {
  const blankDay = (n: number): WorkoutDayStruct => ({ day_number: n, day_label: `Day ${n}`, exercises: [] });
  const [id, setId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [days, setDays] = useState<WorkoutDayStruct[]>([blankDay(1)]);
  const [saving, setSaving] = useState(false);
  const [templatePicker, setTemplatePicker] = useState<number | null>(null);
  const editPlan = (p: WorkoutPlanRow) => { setId(p.id); setName(p.name); setDescription(p.description ?? ''); setDays(p.structure?.length ? p.structure : [blankDay(1)]); };
  const resetForm = () => { setId(null); setName(''); setDescription(''); setDays([blankDay(1)]); };
  const addDay = () => setDays(d => [...d, blankDay(d.length + 1)]);
  const removeDay = (i: number) => setDays(d => d.filter((_, x) => x !== i).map((day, x) => ({ ...day, day_number: x + 1 })));
  const addExercise = (dayIdx: number) => setDays(d => d.map((day, i) => i === dayIdx ? { ...day, exercises: [...day.exercises, { exercise_id: exercises[0]?.id ?? '', sets: '3', reps: '12', weight_direction: 'Bodyweight', est_weight: '', rest_seconds: '60', notes: '' }] } : day));
  const applyTemplate = (dayIdx: number, tpl: DayTemplateRow) => setDays(d => d.map((day, i) => i === dayIdx ? { ...day, day_label: tpl.name, exercises: tpl.exercises.map(ex => ({ ...ex })) } : day));
  const removeExercise = (dayIdx: number, exIdx: number) => setDays(d => d.map((day, i) => i === dayIdx ? { ...day, exercises: day.exercises.filter((_, x) => x !== exIdx) } : day));
  const updateExercise = (dayIdx: number, exIdx: number, patch: Partial<WorkoutExerciseStruct>) => setDays(d => d.map((day, i) => i === dayIdx ? { ...day, exercises: day.exercises.map((ex, x) => x === exIdx ? { ...ex, ...patch } : ex) } : day));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { notify('Plan name is required.'); return; }
    if (!exercises.length) { notify(`Add at least one exercise to the ${tier} library first.`); return; }
    setSaving(true);
    const { error } = await supabase.rpc('admin_upsert_workout_plan', { p_passcode: passcode, p_id: id, p_name: name, p_tier: tier, p_description: description || null, p_structure: days, p_created_by: null });
    setSaving(false);
    if (error) { notify('Could not save that plan.'); return; }
    notify(id ? 'Plan updated.' : 'Plan created.'); resetForm(); onRefresh();
  };
  const remove = async (p: WorkoutPlanRow) => { const { error } = await supabase.rpc('admin_delete_workout_plan', { p_passcode: passcode, p_id: p.id }); if (error) { notify('Could not delete that plan.'); return; } notify('Plan removed.'); onRefresh(); };
  return <div className="grid layout-2">
    <div className="card"><div className="card-title">{id ? 'Edit plan' : `New ${TIER_LABEL[tier].split(' ')[0]} plan`}</div>
      <form onSubmit={submit} className="form-grid">
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Plan name</label><input required value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Free-hand to Push/Pull Mix — 4 Day" /></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Description</label><textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} /></div>
        <div style={{ gridColumn: '1 / -1' }}>
          {days.map((day, dIdx) => <div key={dIdx} className="card" style={{ marginBottom: 12, background: 'rgba(255,255,255,0.02)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <input value={day.day_label} onChange={e => setDays(d => d.map((x, i) => i === dIdx ? { ...x, day_label: e.target.value } : x))} style={{ fontWeight: 700, flex: 1 }} />
              <button type="button" className="button ghost" style={{ padding: '5px 8px', fontSize: 12 }} onClick={() => setTemplatePicker(x => x === dIdx ? null : dIdx)}><ClipboardList size={13} /> Template</button>
              <button type="button" className="button ghost" style={{ padding: '5px 8px' }} onClick={() => addExercise(dIdx)}><Plus size={13} /> Exercise</button>
              {days.length > 1 && <button type="button" className="button ghost" style={{ padding: '5px 8px' }} onClick={() => removeDay(dIdx)}><Trash2 size={13} /></button>}
            </div>
            {templatePicker === dIdx && <div style={{ marginBottom: 10 }}>
              <select style={{ width: '100%' }} defaultValue="" onChange={e => { const tpl = templates.find(x => x.id === e.target.value); if (tpl) { applyTemplate(dIdx, tpl); setTemplatePicker(null); } }}>
                <option value="" disabled>Pick a template to fill this day ({templates.length} available)...</option>
                {Array.from(new Set(templates.map(x => x.split_family))).map(fam => <optgroup label={fam} key={fam}>{templates.filter(x => x.split_family === fam).map(x => <option key={x.id} value={x.id}>{x.name} · {x.level}</option>)}</optgroup>)}
              </select>
              <p className="muted" style={{ fontSize: 11, marginTop: 4 }}>This replaces this day's exercises with the template's — you can still edit everything after.</p>
            </div>}
            {day.exercises.length === 0 && <p className="muted" style={{ fontSize: 12 }}>No exercises yet — tap "Template" to start from one, or "Exercise" to add one by one.</p>}
            {day.exercises.map((ex, eIdx) => <div key={eIdx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr 1fr auto', gap: 6, marginBottom: 6, alignItems: 'center' }}>
              <select value={ex.exercise_id} onChange={e => updateExercise(dIdx, eIdx, { exercise_id: e.target.value })}>{exercises.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              <input value={ex.sets} onChange={e => updateExercise(dIdx, eIdx, { sets: e.target.value })} placeholder="Sets" />
              <input value={ex.reps} onChange={e => updateExercise(dIdx, eIdx, { reps: e.target.value })} placeholder="Reps (12-20)" />
              <select value={ex.weight_direction} onChange={e => updateExercise(dIdx, eIdx, { weight_direction: e.target.value })}>{WEIGHT_DIRECTIONS.map(w => <option key={w}>{w}</option>)}</select>
              <input value={ex.est_weight ?? ''} onChange={e => updateExercise(dIdx, eIdx, { est_weight: e.target.value })} placeholder="Est. weight" />
              <input value={ex.rest_seconds} onChange={e => updateExercise(dIdx, eIdx, { rest_seconds: e.target.value })} placeholder="Rest (s)" />
              <button type="button" className="button ghost" style={{ padding: '5px 7px' }} onClick={() => removeExercise(dIdx, eIdx)}><Minus size={13} /></button>
            </div>)}
          </div>)}
          <button type="button" className="button ghost full" style={{ justifyContent: 'center' }} onClick={addDay}><Plus size={14} /> Add another day</button>
        </div>
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, marginTop: 6 }}>
          <button className="button primary full" disabled={saving} style={{ flex: 1 }}><ClipboardList size={15} /> {saving ? 'Saving...' : id ? 'Save plan' : 'Create plan'}</button>
          {id && <button type="button" className="button ghost" onClick={resetForm}>Cancel</button>}
        </div>
      </form>
    </div>
    <div className="card"><div className="card-title">{TIER_LABEL[tier]} plans <span>{plans.length}</span></div>
      {plans.length ? <div className="activity">{plans.map(p => <div className="activity-item" key={p.id}><div className="activity-icon"><ClipboardList size={15} /></div><div className="activity-copy" style={{ flex: 1 }}><b>{p.name}</b><small>{(p.structure ?? []).length} day{(p.structure ?? []).length === 1 ? '' : 's'}{p.description ? ` · ${p.description}` : ''}</small></div><div style={{ display: 'flex', gap: 4 }}><button className="button ghost" style={{ padding: '5px 8px' }} onClick={() => editPlan(p)}><Settings size={13} /></button><button className="button ghost" style={{ padding: '5px 8px' }} onClick={() => remove(p)}><Trash2 size={13} /></button></div></div>)}</div> : <div className="empty">No plans in this tier yet.</div>}
    </div>
  </div>;
}

function AssignPanel({ passcode, tier, plans, members, notify }: { passcode: string; tier: 'basic' | 'pt' | 'prep'; plans: WorkoutPlanRow[]; members: Member[]; notify: (m: string) => void }) {
  const [memberId, setMemberId] = useState('');
  const [planId, setPlanId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [current, setCurrent] = useState<{ id: string; plan_name: string; tier: string; start_date: string; active: boolean }[]>([]);
  const [logs, setLogs] = useState<{ id: number; exercise_id: string; log_date: string; sets_done: number | null; reps_done: number | null }[]>([]);
  const loadFor = useCallback(async (id: string) => {
    if (!id) { setCurrent([]); setLogs([]); return; }
    const [a, l] = await Promise.all([
      supabase.rpc('admin_list_member_assignments', { p_passcode: passcode, p_member_id: id }),
      supabase.rpc('admin_list_workout_logs', { p_passcode: passcode, p_member_id: id }),
    ]);
    setCurrent((a.data as typeof current) ?? []); setLogs((l.data as typeof logs) ?? []);
  }, [passcode]);
  useEffect(() => { void loadFor(memberId); }, [memberId, loadFor]);
  const assign = async () => {
    if (!memberId || !planId) { notify('Pick a student and a plan first.'); return; }
    setAssigning(true);
    const { error } = await supabase.rpc('admin_assign_workout_plan', { p_passcode: passcode, p_member_id: memberId, p_plan_id: planId, p_start_date: new Date().toISOString().slice(0, 10), p_assigned_by: 'Admin' });
    setAssigning(false);
    if (error) { notify(tier === 'basic' ? 'Could not assign that plan.' : 'Could not assign — this tier requires the owner passcode.'); return; }
    notify(`${TIER_LABEL[tier].split(' ')[0]} plan assigned.`); void loadFor(memberId);
  };
  const setTierUnlock = async (pt: boolean, prep: boolean) => {
    const { error } = await supabase.rpc('admin_set_member_workout_tier', { p_passcode: passcode, p_member_id: memberId, p_pt_unlocked: pt, p_prep_unlocked: prep });
    if (error) { notify('Only the owner passcode can change tier access.'); return; }
    notify('Access updated.');
  };
  const member = members.find(m => m.member_id === memberId);
  return <div className="grid layout-2">
    <div className="card"><div className="card-title">Assign a {TIER_LABEL[tier].split(' ')[0]} plan</div>
      <div className="field"><label>Student</label><select value={memberId} onChange={e => setMemberId(e.target.value)}><option value="">Select a student</option>{members.map(m => <option key={m.member_id} value={m.member_id}>{m.name || m.member_id} · {m.member_id}</option>)}</select></div>
      <div className="field" style={{ marginTop: 14 }}><label>Plan</label><select value={planId} onChange={e => setPlanId(e.target.value)}><option value="">Select a plan</option>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      <button className="button primary" style={{ marginTop: 16, width: '100%', justifyContent: 'center' }} disabled={assigning} onClick={assign}><CheckCircle2 size={15} /> {assigning ? 'Assigning...' : 'Assign plan'}</button>
      {tier !== 'basic' && <p className="muted" style={{ fontSize: 11, marginTop: 10 }}>Assigning a {tier.toUpperCase()} plan automatically unlocks that tier in {member?.name || 'the student'}'s app.</p>}
      {member && tier !== 'basic' && <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
        <p className="sub" style={{ margin: '0 0 8px' }}>Manual tier access for {member.name || member.member_id}:</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className={member.workout_pt_unlocked ? 'button primary' : 'button ghost'} style={{ fontSize: 12 }} onClick={() => setTierUnlock(!member.workout_pt_unlocked, member.workout_prep_unlocked ?? false)}>PT {member.workout_pt_unlocked ? '✓' : ''}</button>
          <button className={member.workout_prep_unlocked ? 'button primary' : 'button ghost'} style={{ fontSize: 12 }} onClick={() => setTierUnlock(member.workout_pt_unlocked ?? false, !member.workout_prep_unlocked)}>Prep {member.workout_prep_unlocked ? '✓' : ''}</button>
        </div>
      </div>}
    </div>
    <div className="card"><div className="card-title">Current assignments {member ? `· ${member.name || member.member_id}` : ''}</div>
      {!memberId ? <div className="empty">Select a student to see their plans and activity.</div> : <>
        {current.length ? <div className="activity" style={{ marginBottom: 16 }}>{current.map(a => <div className="activity-item" key={a.id}><div className="activity-icon"><ClipboardList size={15} /></div><div className="activity-copy"><b>{a.plan_name}</b><small>{TIER_LABEL[a.tier]?.split(' ')[0] ?? a.tier} · since {a.start_date}{a.active ? '' : ' · inactive'}</small></div></div>)}</div> : <p className="muted" style={{ fontSize: 12 }}>No plans assigned yet.</p>}
        <div className="card-title" style={{ padding: 0, marginBottom: 8 }}>Recent logged workouts <span>{logs.length}</span></div>
        {logs.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Date</th><th>Sets</th><th>Reps</th></tr></thead><tbody>{logs.slice(0, 15).map(l => <tr key={l.id}><td>{l.log_date}</td><td>{l.sets_done ?? '—'}</td><td>{l.reps_done ?? '—'}</td></tr>)}</tbody></table></div> : <p className="muted" style={{ fontSize: 12 }}>No workouts logged by the student yet.</p>}
      </>}
    </div>
  </div>;
}

async function compressImageFile(file: File, maxDim = 640, quality = 0.72): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read that image.'));
    image.src = URL.createObjectURL(file);
  });
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Compression failed.')), 'image/jpeg', quality));
}
async function uploadCompressedPhoto(bucket: string, file: File): Promise<string> {
  const blob = await compressImageFile(file);
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.jpg`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw error;
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}
function PhotoUploadField({ label, hint, value, onChange, capture }: { label: string; hint: string; value: string | null; onChange: (url: string, kb: number) => void; capture?: boolean }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [kb, setKb] = useState<number | null>(null);
  const handle = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return; setBusy(true); setError('');
    try {
      const blob = await compressImageFile(file);
      const path = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.jpg`;
      const { error: err } = await supabase.storage.from('member-selfies').upload(path, blob, { contentType: 'image/jpeg' });
      if (err) throw err;
      const { data } = supabase.storage.from('member-selfies').getPublicUrl(path);
      setKb(Math.round(blob.size / 1024)); onChange(data.publicUrl, Math.round(blob.size / 1024));
    } catch { setError('Could not upload that photo. Try again.'); }
    setBusy(false); e.target.value = '';
  };
  return <div className="field" style={{ gridColumn: '1 / -1' }}>
    <label>{label}</label>
    {value ? <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><img src={value} alt="" style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover' }} /><span className="muted" style={{ fontSize: 12 }}>Uploaded{kb ? ` — ${kb}KB` : ''}. <label style={{ color: 'var(--cyan)', cursor: 'pointer' }}>Retake<input type="file" accept="image/*" capture={capture ? 'user' : undefined} onChange={handle} style={{ display: 'none' }} /></label></span></div>
      : <label className="button ghost" style={{ cursor: 'pointer', width: 'fit-content' }}><Smartphone size={15} /> {busy ? 'Uploading...' : 'Take / choose photo'}<input type="file" accept="image/*" capture={capture ? 'user' : undefined} onChange={handle} style={{ display: 'none' }} /></label>}
    <p className="muted" style={{ fontSize: 11, marginTop: 6 }}>{hint}</p>
    {error && <p className="error" style={{ fontSize: 12 }}>{error}</p>}
  </div>;
}
const SELLING_OWNER_KEY = 'rbf_selling_owner_pass';
const SELLING_STAFF_KEY = 'rbf_selling_staff_auth';

function Selling({ onBack, notify }: { onBack: () => void; notify: (m: string) => void }) {
  const [ownerPass, setOwnerPass] = useState<string | null>(() => sessionStorage.getItem(SELLING_OWNER_KEY));
  const [staffAuth, setStaffAuth] = useState<{ phone: string; passcode: string; name: string } | null>(() => {
    const raw = sessionStorage.getItem(SELLING_STAFF_KEY);
    try { return raw ? JSON.parse(raw) : null; } catch { return null; }
  });
  const lockOwner = () => { sessionStorage.removeItem(SELLING_OWNER_KEY); setOwnerPass(null); };
  const lockStaff = () => { sessionStorage.removeItem(SELLING_STAFF_KEY); setStaffAuth(null); };
  const onOwnerLogin = (p: string) => { sessionStorage.setItem(SELLING_OWNER_KEY, p); setOwnerPass(p); };
  const onStaffLogin = (auth: { phone: string; passcode: string; name: string }) => { sessionStorage.setItem(SELLING_STAFF_KEY, JSON.stringify(auth)); setStaffAuth(auth); };
  if (ownerPass) return <SellingOwnerPanel passcode={ownerPass} onLock={lockOwner} onBack={onBack} notify={notify} />;
  if (staffAuth) return <SellingStaffPanel auth={staffAuth} onLock={lockStaff} onBack={onBack} notify={notify} />;
  return <SellingGate onBack={onBack} notify={notify} onOwnerLogin={onOwnerLogin} onStaffLogin={onStaffLogin} />;
}

function SellingGate({ onBack, notify, onOwnerLogin, onStaffLogin }: { onBack: () => void; notify: (m: string) => void; onOwnerLogin: (p: string) => void; onStaffLogin: (auth: { phone: string; passcode: string; name: string }) => void }) {
  const [mode, setMode] = useState<'owner' | 'staff-login' | 'staff-signup'>('staff-login');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [ownerPass, setOwnerPass] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [passcode, setPasscode] = useState('');

  const submitOwner = async (e: FormEvent) => {
    e.preventDefault(); setChecking(true); setError('');
    const { data } = await supabase.rpc('verify_selling_owner', { p_passcode: ownerPass });
    setChecking(false);
    if (data) onOwnerLogin(ownerPass); else { setError('Incorrect owner passcode.'); setOwnerPass(''); }
  };
  const submitStaffLogin = async (e: FormEvent) => {
    e.preventDefault(); setChecking(true); setError('');
    const { data, error: err } = await supabase.rpc('verify_selling_staff_login', { p_phone: phone, p_passcode: passcode });
    setChecking(false);
    const row = Array.isArray(data) ? data[0] : data;
    if (err || !row) { setError('Incorrect phone or passcode.'); return; }
    if (!row.approved) { setError('Your account is pending owner approval. Try again later.'); return; }
    onStaffLogin({ phone, passcode, name: row.name });
  };
  const submitSignup = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || passcode.trim().length < 4) { setError('Name, phone, and a passcode of at least 4 characters are required.'); return; }
    setChecking(true); setError('');
    const { error: err } = await supabase.rpc('selling_staff_signup', { p_name: name, p_phone: phone, p_passcode: passcode });
    setChecking(false);
    if (err) { setError('Could not sign up — that phone number may already be registered.'); return; }
    notify('Signed up! Wait for the owner to approve your account, then log in.');
    setMode('staff-login'); setName(''); setPasscode('');
  };

  return <main className="portal-login"><div className="card" style={{ maxWidth: 400, margin: '8vh auto' }}>
    <Brand />
    <p className="eyebrow" style={{ textAlign: 'center', marginTop: 20 }}>Store</p>
    <h1 className="title" style={{ textAlign: 'center' }}>Selling desk.</h1>
    <p className="sub" style={{ textAlign: 'center' }}>A separate system for product sales — completely apart from gym membership.</p>
    <div style={{ display: 'flex', gap: 6, marginTop: 20 }}>
      <button type="button" className={mode === 'staff-login' ? 'button primary' : 'button ghost'} style={{ flex: 1, justifyContent: 'center', fontSize: 12 }} onClick={() => { setMode('staff-login'); setError(''); }}>Staff login</button>
      <button type="button" className={mode === 'staff-signup' ? 'button primary' : 'button ghost'} style={{ flex: 1, justifyContent: 'center', fontSize: 12 }} onClick={() => { setMode('staff-signup'); setError(''); }}>Staff sign up</button>
      <button type="button" className={mode === 'owner' ? 'button primary' : 'button ghost'} style={{ flex: 1, justifyContent: 'center', fontSize: 12 }} onClick={() => { setMode('owner'); setError(''); }}>Owner</button>
    </div>
    {mode === 'owner' && <form onSubmit={submitOwner} style={{ marginTop: 20 }}>
      <div className="field"><label>Owner passcode</label><input autoFocus type="password" inputMode="numeric" value={ownerPass} onChange={e => setOwnerPass(e.target.value)} placeholder="••••••" /></div>
      {error && <p className="error" style={{ fontSize: 12 }}>{error}</p>}
      <button className="button primary" style={{ width: '100%', justifyContent: 'center', marginTop: 12 }} disabled={checking}><Lock size={15} /> {checking ? 'Checking...' : 'Unlock owner view'}</button>
    </form>}
    {mode === 'staff-login' && <form onSubmit={submitStaffLogin} style={{ marginTop: 20 }}>
      <div className="field"><label>Phone</label><input autoFocus value={phone} onChange={e => setPhone(e.target.value)} placeholder="Your registered phone" /></div>
      <div className="field"><label>Passcode</label><input type="password" value={passcode} onChange={e => setPasscode(e.target.value)} placeholder="••••••" /></div>
      {error && <p className="error" style={{ fontSize: 12 }}>{error}</p>}
      <button className="button primary" style={{ width: '100%', justifyContent: 'center', marginTop: 12 }} disabled={checking}><LogIn size={15} /> {checking ? 'Checking...' : 'Log in'}</button>
    </form>}
    {mode === 'staff-signup' && <form onSubmit={submitSignup} style={{ marginTop: 20 }}>
      <div className="field"><label>Your name</label><input autoFocus value={name} onChange={e => setName(e.target.value)} /></div>
      <div className="field"><label>Phone</label><input value={phone} onChange={e => setPhone(e.target.value)} /></div>
      <div className="field"><label>Choose a passcode</label><input type="password" value={passcode} onChange={e => setPasscode(e.target.value)} placeholder="At least 4 characters" /></div>
      {error && <p className="error" style={{ fontSize: 12 }}>{error}</p>}
      <button className="button primary" style={{ width: '100%', justifyContent: 'center', marginTop: 12 }} disabled={checking}><UserPlus size={15} /> {checking ? 'Submitting...' : 'Sign up'}</button>
      <p className="muted" style={{ fontSize: 11, marginTop: 10, textAlign: 'center' }}>The owner must approve your account before you can log in.</p>
    </form>}
    <button className="button ghost" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} onClick={onBack}><ArrowLeft size={14} /> Back</button>
  </div></main>;
}

function SellingOwnerPanel({ passcode, onLock, onBack, notify }: { passcode: string; onLock: () => void; onBack: () => void; notify: (m: string) => void }) {
  const [tab, setTab] = useState<'staff' | 'products' | 'sales' | 'settings'>('sales');
  const [staff, setStaff] = useState<SellingStaff[]>([]);
  const [products, setProducts] = useState<SellingProduct[]>([]);
  const [sales, setSales] = useState<SellingSale[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const [s, p, sa] = await Promise.all([
      supabase.rpc('selling_admin_list_staff', { p_passcode: passcode }),
      supabase.rpc('selling_list_products', { p_owner_passcode: passcode }),
      supabase.rpc('selling_admin_list_sales', { p_passcode: passcode }),
    ]);
    setStaff((s.data as SellingStaff[]) ?? []); setProducts((p.data as SellingProduct[]) ?? []); setSales((sa.data as SellingSale[]) ?? []); setLoading(false);
  }, [passcode]);
  useEffect(() => { void load(); }, [load]);
  const setStaffStatus = async (s: SellingStaff, approved: boolean, active: boolean) => {
    const { error } = await supabase.rpc('selling_admin_set_staff_status', { p_passcode: passcode, p_staff_id: s.id, p_approved: approved, p_active: active });
    if (error) { notify('Could not update that account.'); return; }
    notify(`${s.name} updated.`); void load();
  };
  const revenue = sales.reduce((sum, x) => sum + (x.paid_amount ?? 0), 0);
  const dueTotal = sales.reduce((sum, x) => sum + (x.due_amount ?? 0), 0);
  const pendingStaff = staff.filter(s => !s.approved);
  return <><Header onBack={onBack} /><div className="shell"><aside className="sidebar" style={{ position: 'static' }}>
    <div className="side-label">Selling desk · Owner</div>
    <nav className="nav">
      {([['sales', 'All sales', CircleDollarSign], ['staff', 'Sales staff', Users], ['products', 'Products', Dumbbell], ['settings', 'Settings', Settings]] as const).map(([key, label, Icon]) =>
        <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={16} />{label}{key === 'staff' && pendingStaff.length > 0 && <span className="pill red" style={{ marginLeft: 'auto', padding: '3px 6px' }}>{pendingStaff.length}</span>}</button>)}
    </nav>
    <div style={{ marginTop: 24, padding: '0 14px' }}><button onClick={onLock} className="button ghost" style={{ width: '100%', justifyContent: 'center', fontSize: 11 }}><Lock size={13} /> Lock</button></div>
  </aside><main className="content">
    {tab === 'sales' && <>
      <div className="page-head"><div><p className="eyebrow">Owner view</p><h1 className="title">All sales</h1></div></div>
      <div className="grid stats">
        <Stat icon={CircleDollarSign} label="Collected" value={money(revenue)} foot="Across all staff" color="var(--gold)" />
        <Stat icon={Wallet} label="Outstanding" value={money(dueTotal)} foot="Still due from customers" color="var(--red)" />
        <Stat icon={Users} label="Sales logged" value={sales.length} foot="All time" color="var(--cyan)" />
      </div>
      <div className="card" style={{ marginTop: 20 }}><div className="card-title">Transactions <span>{sales.length}</span></div>
        {loading ? <div className="empty">Loading...</div> : sales.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Date</th><th>Customer</th><th>Product</th><th>Qty</th><th>Staff</th><th>Paid</th><th>Due</th></tr></thead><tbody>{sales.map(s => <tr key={s.id}><td>{s.sale_date}</td><td>{s.customer_name}<div className="muted" style={{ fontSize: 11 }}>{s.customer_mobile}</div></td><td>{s.product_name}</td><td>{s.quantity}</td><td>{s.sales_person}</td><td>{money(s.paid_amount)}</td><td style={s.due_amount > 0 ? { color: 'var(--red)' } : undefined}>{money(s.due_amount)}</td></tr>)}</tbody></table></div> : <div className="empty">No sales recorded yet.</div>}
      </div>
    </>}
    {tab === 'staff' && <>
      <div className="page-head"><div><p className="eyebrow">Owner view</p><h1 className="title">Sales staff</h1><p className="sub">Approve new signups and manage access.</p></div></div>
      <div className="card"><div className="card-title">Accounts <span>{staff.length}</span></div>
        {loading ? <div className="empty">Loading...</div> : staff.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Phone</th><th>Status</th><th></th></tr></thead><tbody>{staff.map(s => <tr key={s.id}><td><b>{s.name}</b></td><td>{s.phone}</td><td>{!s.approved ? <span className="pill red">Pending</span> : s.active ? <span className="pill">Active</span> : <span className="pill red">Suspended</span>}</td><td style={{ display: 'flex', gap: 6 }}>
          {!s.approved && <button className="button primary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setStaffStatus(s, true, true)}><Check size={13} /> Approve</button>}
          {s.approved && s.active && <button className="button ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setStaffStatus(s, true, false)}>Suspend</button>}
          {s.approved && !s.active && <button className="button ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setStaffStatus(s, true, true)}>Reactivate</button>}
        </td></tr>)}</tbody></table></div> : <div className="empty">No staff signups yet.</div>}
      </div>
    </>}
    {tab === 'products' && <>
      <div className="page-head"><div><p className="eyebrow">Owner view</p><h1 className="title">Products</h1><p className="sub">Catalog is managed by sales staff — this is a read-only view.</p></div></div>
      <div className="card"><div className="card-title">Catalog <span>{products.length}</span></div>
        {loading ? <div className="empty">Loading...</div> : products.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Product</th><th>Category</th><th>MRP</th><th>Stock</th></tr></thead><tbody>{products.map(p => <tr key={p.id}><td><b>{p.name}</b>{p.unit_size && <div className="muted" style={{ fontSize: 11 }}>{p.unit_size}</div>}</td><td>{p.category}</td><td>{money(p.mrp)}</td><td style={p.stock <= p.reorder_threshold ? { color: 'var(--red)' } : undefined}>{p.stock}</td></tr>)}</tbody></table></div> : <div className="empty">No products yet.</div>}
      </div>
    </>}
    {tab === 'settings' && <SellingOwnerSettings passcode={passcode} notify={notify} />}
  </main></div></>;
}

function SellingOwnerSettings({ passcode, notify }: { passcode: string; notify: (m: string) => void }) {
  const [current, setCurrent] = useState(passcode);
  const [next, setNext] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true);
    const { data, error } = await supabase.rpc('set_selling_owner_passcode', { p_current_passcode: current, p_new_passcode: next });
    setSaving(false);
    if (error || !data) { notify('Could not change the passcode — check the current one.'); return; }
    sessionStorage.setItem(SELLING_OWNER_KEY, next);
    notify('Owner passcode updated.'); setNext('');
  };
  return <><div className="page-head"><div><p className="eyebrow">Owner view</p><h1 className="title">Settings</h1></div></div>
    <div className="card" style={{ maxWidth: 420 }}><div className="card-title">Change owner passcode</div>
      <form onSubmit={submit} className="form-grid">
        <div className="field"><label>Current passcode</label><input type="password" value={current} onChange={e => setCurrent(e.target.value)} /></div>
        <div className="field"><label>New passcode</label><input type="password" value={next} onChange={e => setNext(e.target.value)} placeholder="At least 4 characters" /></div>
        <button className="button primary full" disabled={saving} style={{ gridColumn: '1 / -1' }}><KeyRound size={15} /> {saving ? 'Saving...' : 'Update passcode'}</button>
      </form>
    </div></>;
}

function SellingStaffPanel({ auth, onLock, onBack, notify }: { auth: { phone: string; passcode: string; name: string }; onLock: () => void; onBack: () => void; notify: (m: string) => void }) {
  const [tab, setTab] = useState<'sell' | 'products' | 'mysales'>('sell');
  const [products, setProducts] = useState<SellingProduct[]>([]);
  const [mySales, setMySales] = useState<SellingSale[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const [p, s] = await Promise.all([
      supabase.rpc('selling_list_products', { p_staff_passcode: auth.passcode, p_phone: auth.phone, p_active_only: true }),
      supabase.rpc('selling_staff_list_sales', { p_staff_passcode: auth.passcode, p_phone: auth.phone }),
    ]);
    setProducts((p.data as SellingProduct[]) ?? []); setMySales((s.data as SellingSale[]) ?? []); setLoading(false);
  }, [auth.passcode, auth.phone]);
  useEffect(() => { void load(); }, [load]);
  return <><Header onBack={onBack} /><div className="shell"><aside className="sidebar" style={{ position: 'static' }}>
    <div className="side-label">Selling desk · {auth.name}</div>
    <nav className="nav">
      {([['sell', 'Record a sale', CircleDollarSign], ['products', 'Products', Dumbbell], ['mysales', 'My sales', Wallet]] as const).map(([key, label, Icon]) =>
        <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={16} />{label}</button>)}
    </nav>
    <div style={{ marginTop: 24, padding: '0 14px' }}><button onClick={onLock} className="button ghost" style={{ width: '100%', justifyContent: 'center', fontSize: 11 }}><Lock size={13} /> Log out</button></div>
  </aside><main className="content">
    {tab === 'sell' && <RecordSale auth={auth} products={products} notify={notify} onSaved={load} />}
    {tab === 'products' && <StaffProducts auth={auth} products={products} notify={notify} onRefresh={load} />}
    {tab === 'mysales' && <>
      <div className="page-head"><div><p className="eyebrow">My activity</p><h1 className="title">My sales</h1></div></div>
      <div className="card"><div className="card-title">Recent <span>{mySales.length}</span></div>
        {loading ? <div className="empty">Loading...</div> : mySales.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Date</th><th>Customer</th><th>Product</th><th>Qty</th><th>Paid</th><th>Due</th></tr></thead><tbody>{mySales.map(s => <tr key={s.id}><td>{s.sale_date}</td><td>{s.customer_name}</td><td>{s.product_name}</td><td>{s.quantity}</td><td>{money(s.paid_amount)}</td><td style={s.due_amount > 0 ? { color: 'var(--red)' } : undefined}>{money(s.due_amount)}</td></tr>)}</tbody></table></div> : <div className="empty">No sales recorded yet.</div>}
      </div>
    </>}
  </main></div></>;
}

function RecordSale({ auth, products, notify, onSaved }: { auth: { phone: string; passcode: string; name: string }; products: SellingProduct[]; notify: (m: string) => void; onSaved: () => void }) {
  const [form, setForm] = useState({ customerName: '', customerMobile: '', customerAddress: '', productId: '', quantity: '1', tier: 'Retail', unitPrice: '', paid: '', paymentMode: 'Cash', dueDate: '' });
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const selected = products.find(p => p.id === form.productId);
  const tierPrice = (p: SellingProduct | undefined, tier: string) => !p ? 0 : tier === 'Wholesale' ? p.wholesale_price : tier === 'Distributor' ? p.distributor_price : p.mrp;
  const pickProduct = (id: string) => { const p = products.find(x => x.id === id); setForm(f => ({ ...f, productId: id, unitPrice: p ? String(tierPrice(p, f.tier)) : f.unitPrice })); };
  const pickTier = (tier: string) => { setForm(f => ({ ...f, tier, unitPrice: selected ? String(tierPrice(selected, tier)) : f.unitPrice })); };
  const captureLocation = () => {
    if (!navigator.geolocation) { notify('Location is not available on this device.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => { setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setLocating(false); notify('Location captured.'); },
      () => { setLocating(false); notify('Could not get location — continuing without it.'); },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };
  const gross = selected ? Number(form.unitPrice || 0) * Number(form.quantity || 0) : 0;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.customerName.trim() || !form.productId || !form.unitPrice) { notify('Customer name, product, and price are required.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('selling_staff_record_sale', {
      p_staff_passcode: auth.passcode, p_phone: auth.phone,
      p_customer_name: form.customerName, p_customer_mobile: form.customerMobile || null, p_customer_address: form.customerAddress || null,
      p_customer_photo_url: null, p_location_lat: location?.lat ?? null, p_location_lng: location?.lng ?? null,
      p_product_id: form.productId, p_quantity: Number(form.quantity), p_customer_tier: form.tier,
      p_unit_price: Number(form.unitPrice), p_paid_amount: Number(form.paid || gross), p_payment_due_date: form.dueDate || null, p_payment_mode: form.paymentMode,
    });
    setSaving(false);
    if (error) { notify('Could not record that sale.'); return; }
    notify(`Sale to ${form.customerName} recorded.`);
    setForm({ customerName: '', customerMobile: '', customerAddress: '', productId: '', quantity: '1', tier: 'Retail', unitPrice: '', paid: '', paymentMode: 'Cash', dueDate: '' });
    setLocation(null); onSaved();
  };
  return <>
    <div className="page-head"><div><p className="eyebrow">New transaction</p><h1 className="title">Record a sale</h1></div></div>
    <div className="card" style={{ maxWidth: 560 }}>
      <form onSubmit={submit} className="form-grid">
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Customer name</label><input required value={form.customerName} onChange={e => setForm(f => ({ ...f, customerName: e.target.value }))} /></div>
        <div className="field"><label>Mobile</label><input value={form.customerMobile} onChange={e => setForm(f => ({ ...f, customerMobile: e.target.value }))} /></div>
        <div className="field"><label>Address</label><input value={form.customerAddress} onChange={e => setForm(f => ({ ...f, customerAddress: e.target.value }))} /></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Product</label><select required value={form.productId} onChange={e => pickProduct(e.target.value)}><option value="">Select a product</option>{products.map(p => <option key={p.id} value={p.id}>{p.name} {p.unit_size ? `(${p.unit_size})` : ''} — stock {p.stock}</option>)}</select></div>
        <div className="field"><label>Customer tier</label><select value={form.tier} onChange={e => pickTier(e.target.value)}><option>Retail</option><option>Wholesale</option><option>Distributor</option></select></div>
        <div className="field"><label>Quantity</label><input type="number" min={1} value={form.quantity} onChange={e => setForm(f => ({ ...f, quantity: e.target.value }))} /></div>
        <div className="field"><label>Unit price (₹)</label><input type="number" value={form.unitPrice} onChange={e => setForm(f => ({ ...f, unitPrice: e.target.value }))} /></div>
        <div className="field"><label>Amount paid now (₹)</label><input type="number" value={form.paid} onChange={e => setForm(f => ({ ...f, paid: e.target.value }))} placeholder={String(gross || 0)} /></div>
        <div className="field"><label>Payment mode</label><select value={form.paymentMode} onChange={e => setForm(f => ({ ...f, paymentMode: e.target.value }))}><option>Cash</option><option>UPI</option><option>Card</option><option>Credit</option></select></div>
        <div className="field"><label>Payment due date (if any)</label><input type="date" value={form.dueDate} onChange={e => setForm(f => ({ ...f, dueDate: e.target.value }))} /></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <button type="button" className="button ghost full" onClick={captureLocation} disabled={locating}><Radio size={15} /> {locating ? 'Locating...' : location ? 'Location captured ✓' : 'Capture sale location (optional)'}</button>
        </div>
        {gross > 0 && <p className="sub" style={{ gridColumn: '1 / -1', margin: 0 }}>Total: <b>{money(gross)}</b></p>}
        <button className="button primary full" disabled={saving} style={{ gridColumn: '1 / -1' }}><CircleDollarSign size={15} /> {saving ? 'Recording...' : 'Record sale'}</button>
      </form>
    </div>
  </>;
}

function StaffProducts({ auth, products, notify, onRefresh }: { auth: { phone: string; passcode: string; name: string }; products: SellingProduct[]; notify: (m: string) => void; onRefresh: () => void }) {
  const [form, setForm] = useState({ id: null as string | null, name: '', category: '', unitSize: '', mrp: '0', wholesale: '0', distributor: '0', stock: '0', description: '', benefits: '', warnings: '' });
  const [saving, setSaving] = useState(false);
  const resetForm = () => setForm({ id: null, name: '', category: '', unitSize: '', mrp: '0', wholesale: '0', distributor: '0', stock: '0', description: '', benefits: '', warnings: '' });
  const edit = (p: SellingProduct) => setForm({ id: p.id, name: p.name, category: p.category ?? '', unitSize: p.unit_size ?? '', mrp: String(p.mrp), wholesale: String(p.wholesale_price), distributor: String(p.distributor_price), stock: String(p.stock), description: p.description ?? '', benefits: p.benefits ?? '', warnings: p.warnings ?? '' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { notify('Product name is required.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('selling_staff_upsert_product', {
      p_staff_passcode: auth.passcode, p_phone: auth.phone, p_id: form.id,
      p_name: form.name, p_category: form.category || null, p_unit_size: form.unitSize || null,
      p_mrp: Number(form.mrp), p_wholesale: Number(form.wholesale), p_distributor: Number(form.distributor),
      p_stock: Number(form.stock), p_description: form.description || null, p_benefits: form.benefits || null, p_warnings: form.warnings || null, p_image_url: null,
    });
    setSaving(false);
    if (error) { notify('Could not save that product.'); return; }
    notify(form.id ? 'Product updated.' : 'Product added.'); resetForm(); onRefresh();
  };
  return <>
    <div className="page-head"><div><p className="eyebrow">Catalog</p><h1 className="title">Products</h1></div></div>
    <div className="grid layout-2">
      <div className="card"><div className="card-title">{form.id ? 'Edit product' : 'Add product'}</div>
        <form onSubmit={submit} className="form-grid">
          <div className="field" style={{ gridColumn: '1 / -1' }}><label>Name</label><input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
          <div className="field"><label>Category</label><input value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} /></div>
          <div className="field"><label>Unit size</label><input value={form.unitSize} onChange={e => setForm(f => ({ ...f, unitSize: e.target.value }))} placeholder="e.g. 1kg" /></div>
          <div className="field"><label>MRP (retail, ₹)</label><input type="number" value={form.mrp} onChange={e => setForm(f => ({ ...f, mrp: e.target.value }))} /></div>
          <div className="field"><label>Wholesale price (₹)</label><input type="number" value={form.wholesale} onChange={e => setForm(f => ({ ...f, wholesale: e.target.value }))} /></div>
          <div className="field"><label>Distributor price (₹)</label><input type="number" value={form.distributor} onChange={e => setForm(f => ({ ...f, distributor: e.target.value }))} /></div>
          <div className="field"><label>Stock</label><input type="number" value={form.stock} onChange={e => setForm(f => ({ ...f, stock: e.target.value }))} /></div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label>Description</label><textarea rows={2} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label>Benefits</label><textarea rows={2} value={form.benefits} onChange={e => setForm(f => ({ ...f, benefits: e.target.value }))} /></div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label>Warnings</label><textarea rows={2} value={form.warnings} onChange={e => setForm(f => ({ ...f, warnings: e.target.value }))} /></div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
            <button className="button primary full" disabled={saving} style={{ flex: 1 }}><Dumbbell size={15} /> {saving ? 'Saving...' : form.id ? 'Save changes' : 'Add product'}</button>
            {form.id && <button type="button" className="button ghost" onClick={resetForm}>Cancel</button>}
          </div>
        </form>
      </div>
      <div className="card"><div className="card-title">Catalog <span>{products.length}</span></div>
        {products.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Product</th><th>MRP</th><th>Stock</th><th></th></tr></thead><tbody>{products.map(p => <tr key={p.id}><td><b>{p.name}</b>{p.unit_size && <div className="muted" style={{ fontSize: 11 }}>{p.unit_size}</div>}</td><td>{money(p.mrp)}</td><td style={p.stock <= p.reorder_threshold ? { color: 'var(--red)' } : undefined}>{p.stock}</td><td><button className="button ghost" style={{ padding: '5px 8px' }} onClick={() => edit(p)}><Settings size={13} /></button></td></tr>)}</tbody></table></div> : <div className="empty">No products yet — add the first one.</div>}
      </div>
    </div>
  </>;
}

function PublicSignup() {
  const [form, setForm] = useState({
    name: '', mobile: '', whatsapp: '', email: '', dob: '', gender: '', bloodGroup: '', maritalStatus: '',
    fatherName: '', govtId: '', occupation: '', gymExperience: '',
    address: '', city: '', state: '', pin: '',
    heightCm: '', weightKg: '', medicalConditions: '', goal: '',
    consent: false,
  });
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const update = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm(x => ({ ...x, [key]: e.target.value }));
  const bmi = form.heightCm && form.weightKg ? (Number(form.weightKg) / ((Number(form.heightCm) / 100) ** 2)) : null;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErrorMsg('');
    const mobile = normMobile(form.mobile), wa = form.whatsapp ? normMobile(form.whatsapp) : mobile;
    const age = form.dob ? (Date.now() - new Date(form.dob).getTime()) / 31557600000 : 0;
    const problem =
      form.name.trim().length < 2 ? 'Please enter your full name.' :
      !form.gender ? 'Please select your gender.' :
      !/^[6-9]\d{9}$/.test(mobile) ? 'Enter a valid 10-digit mobile number (without +91 or spaces).' :
      !/^[6-9]\d{9}$/.test(wa) ? 'The WhatsApp number must be a valid 10-digit number.' :
      form.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim()) ? 'Please check your email address.' :
      !form.dob || age < 10 || age > 90 ? 'Please enter your correct date of birth.' :
      form.heightCm && (Number(form.heightCm) < 100 || Number(form.heightCm) > 250) ? 'Height should be between 100 and 250 cm.' :
      form.weightKg && (Number(form.weightKg) < 25 || Number(form.weightKg) > 250) ? 'Weight should be between 25 and 250 kg.' :
      form.pin && !/^\d{6}$/.test(form.pin.trim()) ? 'PIN code must be 6 digits.' : '';
    if (problem) { setErrorMsg(problem); return; }
    if (!photoUrl) { setErrorMsg('A selfie photo is required to complete your application.'); return; }
    if (!form.consent) { setErrorMsg('Please confirm the health information consent to continue.'); return; }
    setSaving(true);
    const { error } = await supabase.from('pending_approvals').insert({
      name: form.name.trim(), mobile, whatsapp: wa, email: form.email.trim(), dob: form.dob,
      gender: form.gender, blood_group: form.bloodGroup, marital_status: form.maritalStatus,
      father_name: form.fatherName, govt_id: form.govtId, occupation: form.occupation, gym_experience_years: form.gymExperience,
      address: form.address, city: form.city, state: form.state, pin: form.pin,
      height_cm: form.heightCm ? Number(form.heightCm) : null, weight_kg: form.weightKg ? Number(form.weightKg) : null,
      medical_conditions: form.medicalConditions, goal: form.goal, health_consent: form.consent, status: 'PENDING',
      photo_base64: photoUrl,
    });
    setSaving(false);
    if (error) { setErrorMsg('Something went wrong submitting your application. Please try again.'); return; }
    pingTelegram(`📝 New application: ${form.name} (${form.mobile}) — awaiting review.`);
    setDone(true);
  };
  if (done) return <main className="portal-login"><div className="card" style={{maxWidth:420,margin:'12vh auto',textAlign:'center'}}>
    <CheckCircle2 size={44} color="var(--green)" style={{margin:'0 auto 16px'}} />
    <h1 className="title">Application received!</h1>
    <p className="sub">Bhajrang Fitness will review your application and reach out to activate your Warrior ID. Once approved, log in at <code>/warrior</code>.</p>
  </div></main>;
  return <main className="portal-login"><div className="card" style={{maxWidth:560,margin:'4vh auto'}}>
    <Brand />
    <p className="eyebrow" style={{marginTop:20}}>Join Bhajrang Fitness</p>
    <h1 className="title">Start your membership.</h1>
    <p className="sub">No account needed — fill this out and our team will set up your Warrior ID.</p>
    <p className="muted" style={{fontSize:11,margin:'8px 0 0'}}>Fields marked <span style={{color:'var(--gold)'}}>*</span> are required.</p>
    <form onSubmit={submit} style={{marginTop:22}}>
      <div className="card-title" style={{margin:'0 0 10px'}}>Personal details</div>
      <div className="form-grid">
        <div className="field" style={{gridColumn:'1 / -1'}}><label>Full name</label><input required autoComplete="name" value={form.name} onChange={update('name')} placeholder="Your name" /></div>
        <div className="field"><label>Father's / Guardian's name</label><input value={form.fatherName} onChange={update('fatherName')} /></div>
        <div className="field"><label>Date of birth</label><input required type="date" autoComplete="bday" max={new Date().toISOString().slice(0,10)} value={form.dob} onChange={update('dob')} /></div>
        <div className="field"><label>Gender</label><select required value={form.gender} onChange={update('gender')}><option value="">Select</option><option>Male</option><option>Female</option><option>Other</option></select></div>
        <div className="field"><label>Marital status</label><select value={form.maritalStatus} onChange={update('maritalStatus')}><option value="">Prefer not to say</option><option>Single</option><option>Married</option><option>Other</option></select></div>
        <div className="field"><label>Mobile</label><input required type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} pattern="[6-9][0-9]{9}" title="10-digit Indian mobile number" value={form.mobile} onChange={update('mobile')} placeholder="10-digit number" /></div>
        <div className="field"><label>WhatsApp (if different)</label><input type="tel" inputMode="numeric" maxLength={10} pattern="[6-9][0-9]{9}" title="10-digit Indian mobile number" value={form.whatsapp} onChange={update('whatsapp')} placeholder="Same as mobile if blank" /></div>
        <div className="field" style={{gridColumn:'1 / -1'}}><label>Email (optional)</label><input type="email" autoComplete="email" value={form.email} onChange={update('email')} placeholder="you@example.com" /></div>
      </div>
      <div className="card-title" style={{margin:'22px 0 10px'}}>Identification</div>
      <div className="form-grid">
        <div className="field"><label>Govt. ID number (Aadhaar/PAN/etc.)</label><input value={form.govtId} onChange={update('govtId')} placeholder="For membership verification" /></div>
        <div className="field"><label>Occupation / working details</label><input autoComplete="organization-title" value={form.occupation} onChange={update('occupation')} placeholder="e.g. Software Engineer, Student" /></div>
        <div className="field" style={{gridColumn:'1 / -1'}}><label>Address</label><input autoComplete="street-address" value={form.address} onChange={update('address')} /></div>
        <div className="field"><label>City</label><input autoComplete="address-level2" value={form.city} onChange={update('city')} /></div>
        <div className="field"><label>State</label><input autoComplete="address-level1" value={form.state} onChange={update('state')} /></div>
        <div className="field"><label>PIN code</label><input inputMode="numeric" autoComplete="postal-code" maxLength={6} pattern="[0-9]{6}" title="6-digit PIN code" value={form.pin} onChange={update('pin')} /></div>
      </div>
      <div className="card-title" style={{margin:'22px 0 10px'}}>Health & body parameters</div>
      <p className="muted" style={{fontSize:11,marginTop:-6,marginBottom:10}}>This helps our trainers build a safe, personalized program for you.</p>
      <div className="form-grid">
        <div className="field"><label>Height (cm)</label><input type="number" inputMode="numeric" min={100} max={250} value={form.heightCm} onChange={update('heightCm')} placeholder="e.g. 170" /></div>
        <div className="field"><label>Weight (kg)</label><input type="number" inputMode="decimal" min={25} max={250} step="0.1" value={form.weightKg} onChange={update('weightKg')} placeholder="e.g. 70" /></div>
        <div className="field"><label>Blood group</label><select value={form.bloodGroup} onChange={update('bloodGroup')}><option value="">Select</option>{['A+','A-','B+','B-','O+','O-','AB+','AB-'].map(b=><option key={b}>{b}</option>)}</select></div>
        <div className="field"><label>Prior gym experience (years)</label><input inputMode="decimal" value={form.gymExperience} onChange={update('gymExperience')} placeholder="e.g. 2" /></div>
        {bmi && <div className="field" style={{gridColumn:'1 / -1'}}><label>Estimated BMI</label><div className="calc-result" style={{fontSize:22}}>{bmi.toFixed(1)}</div></div>}
        <div className="field full" style={{gridColumn:'1 / -1'}}><label>Any medical conditions, injuries, or issues we should know about?</label><textarea rows={3} value={form.medicalConditions} onChange={update('medicalConditions')} placeholder="e.g. lower back pain, asthma, high BP, recent surgery — or write 'None'" /></div>
        <div className="field full" style={{gridColumn:'1 / -1'}}><label>Primary fitness goal</label><select required value={form.goal} onChange={update('goal')}><option value="">Choose a goal</option><option>Build muscle</option><option>Lose fat</option><option>Improve strength</option><option>General fitness</option><option>Rehabilitation / recovery</option></select></div>
      </div>
      <div className="card-title" style={{margin:'22px 0 10px'}}>Identity photo</div>
      <div className="form-grid">
        <PhotoUploadField label="Selfie (required)" hint="Used for your Warrior ID card and reception verification. Compressed automatically, uses very little storage." value={photoUrl} onChange={setPhotoUrl} capture />
      </div>
      <label className="consent" style={{display:'flex',gap:10,alignItems:'flex-start',marginTop:18,fontSize:12,color:'#a8b4c4',lineHeight:1.5,padding:'10px 0',cursor:'pointer'}}>
        <input type="checkbox" required checked={form.consent} onChange={e=>setForm(f=>({...f,consent:e.target.checked}))} style={{marginTop:1}} />
        I consent to Bhajrang Fitness collecting and storing this health and personal information to build my training program and for gym records.
      </label>
      {errorMsg && <p className="error" role="alert" style={{fontSize:12,marginTop:10}}>{errorMsg}</p>}
      <button className="button primary full" disabled={saving} style={{width:'100%',justifyContent:'center',marginTop:18}}><UserPlus size={15}/> {saving?'Submitting...':'Submit application'}</button>
    </form>
    <p className="muted" style={{fontSize:12,marginTop:16,textAlign:'center'}}>Already a member? <a href="/warrior" style={{color:'var(--cyan)',display:'inline-block',padding:'12px 4px'}}>Log in to your Warrior portal</a></p>
  </div></main>;
}

function UpiQrButton({ vpa, amount, note }: { vpa: string; amount: number; note: string }) {
  const [open, setOpen] = useState(false);
  if (!vpa) return null;
  return <div style={{position:'relative',display:'inline-block'}}>
    <button type="button" className="button ghost" style={{padding:'6px 8px'}} onClick={()=>setOpen(o=>!o)} title="Show UPI QR"><CreditCard size={13}/></button>
    {open && <div className="card" style={{position:'absolute',right:0,top:'110%',zIndex:20,padding:16,textAlign:'center',minWidth:200}}>
      <UpiQr vpa={vpa} amount={amount} note={note} size={150} />
      <p className="muted" style={{fontSize:11,marginTop:8}}>Scan with any UPI app · {money(amount)}</p>
    </div>}
  </div>;
}

function NoticesDesk({ notify }: { notify: (m: string) => void }) {
  const [notices, setNotices] = useState<{ id: string; title: string; body: string; active: boolean; created_at: string }[]>([]);
  const [freezes, setFreezes] = useState<{ id: string; member_id: string; reason: string | null; status: string; requested_at: string }[]>([]);
  const [form, setForm] = useState({ title: '', body: '' });
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    const [n, f] = await Promise.all([
      supabase.rpc('admin_notice_list', { p_passcode: adminPass() }),
      supabase.rpc('admin_freeze_list_pending', { p_passcode: adminPass() }),
    ]);
    setNotices(n.data ?? []); setFreezes(f.data ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const post = async (e: FormEvent) => {
    e.preventDefault(); if (!form.title.trim()) return; setSaving(true);
    await supabase.rpc('admin_notice_add', { p_passcode: adminPass(), p_title: form.title, p_body: form.body });
    setSaving(false); setForm({ title: '', body: '' }); notify('Notice posted to the Warrior app.'); void load();
  };
  const toggle = async (n: { id: string; active: boolean }) => { await supabase.rpc('admin_notice_set_active', { p_passcode: adminPass(), p_id: n.id, p_active: !n.active }); void load(); };
  const resolveFreeze = async (id: string, status: 'APPROVED' | 'DECLINED') => { await supabase.rpc('admin_freeze_resolve', { p_passcode: adminPass(), p_id: id, p_status: status }); notify(`Freeze request ${status.toLowerCase()}.`); void load(); };
  return <>
    <div className="page-head"><div><p className="eyebrow">Communication</p><h1 className="title">Notices & Freeze Requests</h1><p className="sub">Broadcast announcements to every member's app, and review pause requests.</p></div></div>
    <div className="grid layout-2">
      <div className="card"><div className="card-title">Post a notice</div>
        <form onSubmit={post} className="form-grid">
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Title</label><input required value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))} placeholder="e.g. Closed for Diwali on Nov 1" /></div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Details</label><textarea rows={3} value={form.body} onChange={e=>setForm(f=>({...f,body:e.target.value}))} /></div>
          <button className="button primary full" disabled={saving} style={{gridColumn:'1 / -1'}}><Bell size={15}/> {saving?'Posting...':'Post to all members'}</button>
        </form>
        <div style={{marginTop:18}}>{notices.map(n => <div className="activity-item" key={n.id}><div className="activity-icon"><Bell size={15}/></div><div className="activity-copy"><b>{n.title}</b><small>{new Date(n.created_at).toLocaleDateString()}</small></div><button className={n.active?'pill':'pill red'} style={{marginLeft:'auto',cursor:'pointer',border:'none'}} onClick={()=>toggle(n)}>{n.active?'LIVE':'HIDDEN'}</button></div>)}</div>
      </div>
      <div className="card"><div className="card-title">Freeze requests <span>{freezes.length} pending</span></div>
        {freezes.length ? <div className="activity">{freezes.map(f => <div className="activity-item" key={f.id}><div className="activity-icon"><Clock3 size={15}/></div><div className="activity-copy"><b>{f.member_id}</b><small>{f.reason||'No reason given'}</small></div><div style={{display:'flex',gap:6}}><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>resolveFreeze(f.id,'APPROVED')}><Check size={13}/></button><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>resolveFreeze(f.id,'DECLINED')}><X size={13}/></button></div></div>)}</div> : <div className="empty">No pending freeze requests.</div>}
      </div>
    </div>
  </>;
}

function PaymentSettings({ passcode, notify }: { passcode: string; notify: (m: string) => void }) {
  const [vpa, setVpa] = useState(''); const [address, setAddress] = useState(''); const [saving, setSaving] = useState(false);
  const [currentPass, setCurrentPass] = useState(''); const [newPass, setNewPass] = useState(''); const [confirmPass, setConfirmPass] = useState(''); const [changing, setChanging] = useState(false);
  const [brochureUrl, setBrochureUrl] = useState(''); const [brochureUploading, setBrochureUploading] = useState(false);
  useEffect(() => { void supabase.from('gym_settings').select('key,value').in('key', ['upi_vpa', 'gym_address', 'brochure_url']).then(({ data }) => { data?.forEach(r => { if (r.key === 'upi_vpa') setVpa(r.value || ''); if (r.key === 'gym_address') setAddress(r.value || ''); if (r.key === 'brochure_url') setBrochureUrl(r.value || ''); }); }); }, []);
  const save = async (e: FormEvent) => { e.preventDefault(); if (vpa.trim() && !isValidVpa(vpa)) { notify('That UPI ID does not look right. It should look like name@bank, for example BHARATPE.9E0Y0V1P7C053477@unitype'); return; } setSaving(true); const { error } = await supabase.rpc('admin_save_settings', { p_passcode: passcode, p_upi_vpa: vpa, p_gym_address: address }); setSaving(false); notify(error ? 'Could not save settings.' : 'Payment settings saved — QR codes on invoices are now live.'); };
  const changePasscode = async (e: FormEvent) => {
    e.preventDefault();
    if (newPass !== confirmPass) { notify('New passcode and confirmation do not match.'); return; }
    setChanging(true);
    const { data, error } = await supabase.rpc('set_owner_passcode', { p_current_passcode: currentPass, p_new_passcode: newPass });
    setChanging(false);
    if (error || data !== true) { notify('Could not change passcode — check your current passcode.'); return; }
    setCurrentPass(''); setNewPass(''); setConfirmPass(''); notify('Owner passcode changed. Use the new one next time you unlock the vault.');
  };
  const uploadBrochure = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return; setBrochureUploading(true);
    try {
      const ext = file.type === 'application/pdf' ? 'pdf' : 'jpg';
      const path = `brochure-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('gym-documents').upload(path, file, { contentType: file.type });
      if (upErr) throw upErr;
      const { data } = supabase.storage.from('gym-documents').getPublicUrl(path);
      const { error: rpcErr } = await supabase.rpc('admin_set_brochure', { p_passcode: passcode, p_url: data.publicUrl });
      if (rpcErr) throw rpcErr;
      setBrochureUrl(data.publicUrl); notify('Brochure uploaded — now visible to members.');
    } catch { notify('Could not upload the brochure.'); }
    setBrochureUploading(false); e.target.value = '';
  };
  const removeBrochure = async () => { const { error } = await supabase.rpc('admin_set_brochure', { p_passcode: passcode, p_url: '' }); if (!error) { setBrochureUrl(''); notify('Brochure removed.'); } };
  return <><div className="page-head"><div><p className="eyebrow">Owner settings</p><h1 className="title">Payment Settings</h1><p className="sub">Your UPI ID powers free QR-code payments on every invoice — no payment gateway or fees.</p></div></div>
    <div className="grid layout-2">
    <div className="card" style={{maxWidth:480}}><form onSubmit={save} className="form-grid">
      <div className="field" style={{gridColumn:'1 / -1'}}><label>UPI ID (VPA)</label><input value={vpa} onChange={e=>setVpa(e.target.value)} placeholder="yourgym@okaxis" /></div>
      <div className="field" style={{gridColumn:'1 / -1'}}><label>Gym address (for invoices)</label><input value={address} onChange={e=>setAddress(e.target.value)} placeholder="Full address" /></div>
      <button className="button primary full" disabled={saving} style={{gridColumn:'1 / -1'}}>{saving?'Saving...':'Save settings'}</button>
    </form></div>
    <div className="card" style={{maxWidth:480}}>
      <div className="card-title">Gym brochure</div>
      <p className="muted" style={{fontSize:12,marginBottom:12}}>Upload your packages/features brochure (PDF or image) — members see a download link in the Warrior app and on the Join page.</p>
      {brochureUrl ? <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:12}}><a href={brochureUrl} target="_blank" rel="noreferrer" className="button ghost"><FileText size={14}/> View current brochure</a><button type="button" className="button ghost" onClick={removeBrochure}><Trash2 size={13}/></button></div> : <p className="muted" style={{fontSize:12,marginBottom:12}}>No brochure uploaded yet.</p>}
      <label className="button primary" style={{cursor:'pointer',width:'fit-content'}}>{brochureUploading?'Uploading...':<><FileText size={15}/> {brochureUrl?'Replace brochure':'Upload brochure'}</>}<input type="file" accept="application/pdf,image/*" onChange={uploadBrochure} style={{display:'none'}}/></label>
    </div>
    <div className="card" style={{maxWidth:480}}>
      <div className="card-title">Change owner passcode</div>
      <form onSubmit={changePasscode} className="form-grid">
        <div className="field" style={{gridColumn:'1 / -1'}}><label>Current passcode</label><input type="password" inputMode="numeric" value={currentPass} onChange={e=>setCurrentPass(e.target.value)} required /></div>
        <div className="field"><label>New passcode</label><input type="password" inputMode="numeric" value={newPass} onChange={e=>setNewPass(e.target.value)} required /></div>
        <div className="field"><label>Confirm new passcode</label><input type="password" inputMode="numeric" value={confirmPass} onChange={e=>setConfirmPass(e.target.value)} required /></div>
        <button className="button primary full" disabled={changing} style={{gridColumn:'1 / -1'}}><KeyRound size={15}/> {changing?'Changing...':'Change passcode'}</button>
      </form>
    </div>
    </div>
  </>;
}

const EDITABLE_FIELDS = [
  ['name','Full name','text'],['phone','Phone','text'],['whatsapp','WhatsApp','text'],['email','Email','email'],
  ['dob','Date of birth','date'],['gender','Gender','select-gender'],['blood_group','Blood group','select-blood'],
  ['marital_status','Marital status','text'],['father_name',"Father's name",'text'],['govt_id','Govt. ID','text'],
  ['occupation','Occupation','text'],['address','Address','text'],['city','City','text'],['state','State','text'],
  ['pin','PIN code','text'],['gym_experience_years','Gym experience (yrs)','text'],
  ['height_cm','Height (cm)','number'],['weight_kg','Weight (kg)','number'],
  ['goal','Primary goal','text'],['medical_conditions','Medical conditions','textarea'],
] as const;

function FieldInput({ f, label, kind, value, onChange }: { f: string; label: string; kind: string; value: string; onChange: (v: string) => void }) {
  const full = kind === 'textarea' || f === 'address';
  return <div className="field" style={full ? { gridColumn: '1 / -1' } : undefined}>
    <label>{label}</label>
    {kind === 'textarea' ? <textarea rows={2} value={value} onChange={e => onChange(e.target.value)} />
      : kind === 'select-gender' ? <select value={value} onChange={e => onChange(e.target.value)}><option value="">—</option><option>Male</option><option>Female</option><option>Other</option></select>
      : kind === 'select-blood' ? <select value={value} onChange={e => onChange(e.target.value)}><option value="">—</option>{['A+','A-','B+','B-','O+','O-','AB+','AB-'].map(b => <option key={b}>{b}</option>)}</select>
      : <input type={kind} value={value} onChange={e => onChange(e.target.value)} />}
  </div>;
}

function MemberEditModal({ member, passcode, onClose, onSaved }: { member: Member; passcode: string; onClose: () => void; onSaved: () => void }) {
  const rec = member as unknown as Record<string, unknown>;
  const [form, setForm] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    EDITABLE_FIELDS.forEach(([f]) => { init[f] = rec[f] == null ? '' : String(rec[f]); });
    init.package = member.package ?? ''; init.joining_date = member.joining_date ?? ''; init.expiry_date = member.expiry_date ?? '';
    return init;
  });
  const [saving, setSaving] = useState(false);
  const set = (f: string) => (v: string) => setForm(x => ({ ...x, [f]: v }));
  const missing = EDITABLE_FIELDS.filter(([f]) => !form[f]).length;
  const save = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true);
    const { error } = await supabase.rpc('admin_update_member', { p_passcode: passcode, p_member_id: member.member_id, p_changes: form });
    setSaving(false);
    if (!error) onSaved();
  };
  return <div className="modal-backdrop"><form className="modal" onSubmit={save} style={{maxWidth:720}}>
    <div className="modal-head"><div><p className="eyebrow">{member.member_id}</p><h2 style={{margin:0}}>{member.name || 'Member'}</h2><p className="sub">{missing > 0 ? `${missing} field${missing===1?'':'s'} still empty — fill what you can.` : 'All details complete.'}</p></div><button type="button" className="close" onClick={onClose}><X/></button></div>
    <div className="card-title" style={{margin:'6px 0 10px'}}>Membership</div>
    <div className="form-grid">
      <div className="field"><label>Package</label><input value={form.package} onChange={e=>set('package')(e.target.value)} /></div>
      <div className="field"><label>Joining date</label><input type="date" value={form.joining_date} onChange={e=>set('joining_date')(e.target.value)} /></div>
      <div className="field"><label>Expiry date</label><input type="date" value={form.expiry_date} onChange={e=>set('expiry_date')(e.target.value)} /></div>
    </div>
    <div className="card-title" style={{margin:'18px 0 10px'}}>Personal & health details</div>
    <div className="form-grid">
      {EDITABLE_FIELDS.map(([f, label, kind]) => <FieldInput key={f} f={f} label={label} kind={kind} value={form[f] ?? ''} onChange={set(f)} />)}
    </div>
    <div style={{display:'flex',justifyContent:'flex-end',gap:10,marginTop:22}}><button type="button" className="button ghost" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving}>{saving?'Saving...':'Save changes'}</button></div>
  </form></div>;
}

function MemberSelfEdit({ member, onClose, notify }: { member: Member; onClose: () => void; notify: (m: string) => void }) {
  const rec = member as unknown as Record<string, unknown>;
  const SELF_FIELDS = EDITABLE_FIELDS.filter(([f]) => f !== 'govt_id');
  const [form, setForm] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    SELF_FIELDS.forEach(([f]) => { init[f] = rec[f] == null ? '' : String(rec[f]); });
    return init;
  });
  const [pass, setPass] = useState('');
  const [newPic, setNewPic] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (f: string) => (v: string) => setForm(x => ({ ...x, [f]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(''); setSaving(true);
    const changed: Record<string, string> = {};
    SELF_FIELDS.forEach(([f]) => { const orig = rec[f] == null ? '' : String(rec[f]); if (form[f] !== orig) changed[f] = form[f]; });
    if (newPic) changed.profile_pic = newPic;
    if (!Object.keys(changed).length) { setSaving(false); setError('Nothing has been changed yet.'); return; }
    const { error: err } = await supabase.rpc('member_request_profile_change', { p_member_id: member.member_id, p_passcode: pass, p_changes: changed });
    setSaving(false);
    if (err) { setError('Could not submit — check your passcode.'); return; }
    notify('Update sent to reception for approval.'); onClose();
  };
  return <div className="modal-backdrop"><form className="modal" onSubmit={submit} style={{maxWidth:680}}>
    <div className="modal-head"><div><p className="eyebrow">My profile</p><h2 style={{margin:0}}>Update my details</h2><p className="sub">Changes go to reception for approval before they appear on your profile.</p></div><button type="button" className="close" onClick={onClose}><X/></button></div>
    <div className="form-grid"><PhotoUploadField label="Profile picture (selfie)" hint="Take a clear, front-facing selfie" value={newPic ?? member.profile_pic} onChange={url => setNewPic(url)} capture />{SELF_FIELDS.map(([f, label, kind]) => <FieldInput key={f} f={f} label={label} kind={kind} value={form[f] ?? ''} onChange={set(f)} />)}</div>
    <div className="field" style={{marginTop:14}}><label>Confirm with your passcode</label><input required type="password" inputMode="numeric" maxLength={4} value={pass} onChange={e=>setPass(e.target.value)} placeholder="4 digits" /></div>
    {error && <p className="error" style={{fontSize:12}}>{error}</p>}
    <div style={{display:'flex',justifyContent:'flex-end',gap:10,marginTop:18}}><button type="button" className="button ghost" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving}>{saving?'Sending...':'Send for approval'}</button></div>
  </form></div>;
}

function ChangeRequestsDesk({ passcode, notify }: { passcode: string; notify: (m: string) => void }) {
  const [reqs, setReqs] = useState<{ id: string; member_id: string; changes: Record<string, string>; requested_at: string }[]>([]);
  const load = useCallback(async () => { const { data } = await supabase.rpc('admin_list_change_requests', { p_passcode: passcode }); setReqs(data ?? []); }, [passcode]);
  useEffect(() => { void load(); }, [load]);
  const resolve = async (id: string, approve: boolean) => {
    const { error } = await supabase.rpc('admin_resolve_change_request', { p_passcode: passcode, p_request_id: id, p_approve: approve });
    if (error) { notify('Could not process that request.'); return; }
    notify(approve ? 'Changes applied to the member record.' : 'Request declined.'); void load();
  };
  if (!reqs.length) return <div className="card" style={{marginBottom:20}}><div className="card-title">Member update requests <span>None pending</span></div><div className="empty">No members have requested profile changes.</div></div>;
  return <div className="card" style={{marginBottom:20,borderColor:'var(--gold)'}}>
    <div className="card-title">Member update requests <span>{reqs.length} pending</span></div>
    {reqs.map(r => <div key={r.id} style={{borderTop:'1px solid var(--line)',paddingTop:12,marginTop:12}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:12}}>
        <div><b>{r.member_id}</b><div className="muted" style={{fontSize:11}}>{new Date(r.requested_at).toLocaleString()}</div>
          <div style={{marginTop:6,fontSize:13}}>{Object.entries(r.changes).map(([k,v]) => <div key={k}><span className="muted">{k === 'profile_pic' ? 'new profile picture' : k}:</span> {k === 'profile_pic' ? <img src={String(v)} alt="New selfie" style={{width:72,height:72,borderRadius:'50%',objectFit:'cover',border:'2px solid var(--gold)',verticalAlign:'middle'}} /> : (String(v) || <i className="muted">(cleared)</i>)}</div>)}</div>
        </div>
        <div style={{display:'flex',gap:6}}><button className="button primary" style={{padding:'6px 10px'}} onClick={()=>resolve(r.id,true)}><Check size={13}/></button><button className="button ghost" style={{padding:'6px 10px'}} onClick={()=>resolve(r.id,false)}><X size={13}/></button></div>
      </div>
    </div>)}
  </div>;
}

function MemberVaultAccess({ members, passcode, notify }: { members: Member[]; passcode: string; notify: (m: string) => void }) {
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Member | null>(null);
  const [vault, setVault] = useState<{ passcode: string; mobile: string; join_date: string } | null>(null);
  const [customCode, setCustomCode] = useState('');
  const [busy, setBusy] = useState(false);
  const results = q.length >= 2 ? members.filter(m => (m.name || '').toLowerCase().includes(q.toLowerCase()) || m.member_id.toLowerCase().includes(q.toLowerCase()) || m.phone.includes(q)).slice(0, 8) : [];
  const openMember = async (m: Member) => {
    setSelected(m); setVault(null); setBusy(true);
    const { data } = await supabase.rpc('admin_get_member_vault', { p_passcode: passcode, p_member_id: m.member_id });
    const row = Array.isArray(data) ? data[0] : data;
    setBusy(false);
    if (row) setVault(row);
  };
  const reset = async (custom?: string) => {
    if (!selected) return; setBusy(true);
    const { data, error } = await supabase.rpc('admin_reset_member_passcode', { p_passcode: passcode, p_member_id: selected.member_id, p_new_passcode: custom || null });
    setBusy(false);
    if (error || !data) { notify('Could not reset the passcode.'); return; }
    setVault(v => v ? { ...v, passcode: data as string } : v); setCustomCode('');
    notify(`New passcode for ${selected.name || selected.member_id}: ${data}`);
  };
  return <>
    <div className="page-head"><div><p className="eyebrow">Ghost vault</p><h1 className="title">Member Vault Access</h1><p className="sub">Look up a member's login passcode, reset it, or resend it by WhatsApp if they've forgotten it or lost access.</p></div></div>
    <div className="grid layout-2">
      <div className="card">
        <div className="card-title">Find a member</div>
        <div style={{position:'relative',marginBottom:14}}><Search size={14} color="#728297" style={{position:'absolute',left:12,top:12}}/><input className="search" style={{paddingLeft:34,width:'100%'}} placeholder="Search by name, ID, or phone" value={q} onChange={e=>setQ(e.target.value)}/></div>
        {results.length ? <div className="activity">{results.map(m => <div key={m.member_id} className="activity-item" style={{cursor:'pointer'}} onClick={()=>openMember(m)}><div className="activity-icon"><Users size={15}/></div><div className="activity-copy"><b>{m.name||m.member_id}</b><small>{m.member_id} · {m.phone}</small></div></div>)}</div> : q.length >= 2 ? <div className="empty">No matches.</div> : null}
      </div>
      <div className="card">
        {!selected ? <div className="empty"><KeyRound size={24} style={{marginBottom:10}}/><br/>Search and select a member to view or reset their vault access.</div> : busy && !vault ? <div className="empty">Loading vault...</div> : <>
          <div className="card-title">{selected.name || selected.member_id} <span>{selected.member_id}</span></div>
          {vault ? <>
            <div style={{display:'flex',justifyContent:'space-between',padding:'10px 0',borderBottom:'1px solid var(--line)'}}><span className="muted">Current passcode</span><b style={{fontSize:20,letterSpacing:'.1em',color:'var(--gold)'}}>{vault.passcode}</b></div>
            <div style={{display:'flex',justifyContent:'space-between',padding:'10px 0',borderBottom:'1px solid var(--line)'}}><span className="muted">Registered mobile</span><b>{vault.mobile}</b></div>
            <div style={{display:'flex',justifyContent:'space-between',padding:'10px 0',marginBottom:14}}><span className="muted">Vault created</span><b>{vault.join_date}</b></div>
            <button className="button primary full" disabled={busy} style={{width:'100%',justifyContent:'center'}} onClick={()=>reset()}><RefreshCw size={15}/> Generate new random passcode</button>
            <div style={{display:'flex',gap:8,marginTop:10}}>
              <input value={customCode} onChange={e=>setCustomCode(e.target.value)} placeholder="Or set a custom code" style={{flex:1}} />
              <button className="button ghost" disabled={busy||!customCode} onClick={()=>reset(customCode)}>Set</button>
            </div>
            <a className="button ghost full" style={{width:'100%',justifyContent:'center',marginTop:14}} href={`https://wa.me/91${vault.mobile}?text=${encodeURIComponent(`Hi ${selected.name||''}, your Bhajrang Fitness Warrior ID is ${selected.member_id} and your passcode is ${vault.passcode}. Log in at the Warrior app anytime.`)}`} target="_blank" rel="noreferrer"><Smartphone size={15}/> Send ID & passcode via WhatsApp</a>
          </> : <div className="empty">No vault record found for this member.</div>}
        </>}
      </div>
    </div>
  </>;
}

function ProgressPhotos({ memberId, passcode, notify }: { memberId: string; passcode: string; notify: (m: string) => void }) {
  const [photos, setPhotos] = useState<{ id: string; photo_url: string; taken_at: string; note: string | null }[]>([]);
  const [uploading, setUploading] = useState(false);
  const load = useCallback(async () => { const { data } = await supabase.rpc('member_list_progress_photos', { p_member_id: memberId, p_passcode: passcode }); setPhotos(data ?? []); }, [memberId, passcode]);
  useEffect(() => { void load(); }, [load]);
  const handle = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return; setUploading(true);
    try {
      const url = await uploadCompressedPhoto('progress-photos', file);
      { const { error } = await supabase.rpc('member_add_progress_photo', { p_member_id: memberId, p_passcode: passcode, p_photo_url: url }); if (error) throw error; }
      notify('Progress photo added.'); void load();
    } catch { notify('Could not upload that photo.'); }
    setUploading(false); e.target.value = '';
  };
  const remove = async (id: string) => { await supabase.rpc('member_delete_progress_photo', { p_member_id: memberId, p_passcode: passcode, p_id: id }); void load(); };
  return <div className="card" style={{ marginTop: 20 }}>
    <div className="card-title">My progress photos <span>{photos.length} saved</span></div>
    <label className="button primary" style={{ cursor: 'pointer', width: 'fit-content', marginBottom: 14 }}><Smartphone size={15} /> {uploading ? 'Uploading...' : 'Add a progress photo'}<input type="file" accept="image/*" onChange={handle} style={{ display: 'none' }} /></label>
    {photos.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(90px,1fr))', gap: 10 }}>
      {photos.map(p => <div key={p.id} style={{ position: 'relative' }}>
        <img src={p.photo_url} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 8 }} />
        <div className="muted" style={{ fontSize: 10, marginTop: 3, textAlign: 'center' }}>{p.taken_at}</div>
        <button onClick={() => remove(p.id)} style={{ position: 'absolute', top: 4, right: 4, background: '#000a', border: 'none', borderRadius: 6, padding: 3, cursor: 'pointer' }}><X size={12} color="#fff" /></button>
      </div>)}
    </div> : <div className="empty">No progress photos yet — track your transformation over time.</div>}
  </div>;
}

function usePackages() {
  const [packages, setPackages] = useState<Package[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { const { data } = await supabase.from('packages').select('*').order('duration_months', { ascending: true }); setPackages((data as Package[]) ?? []); setLoading(false); }, []);
  useEffect(() => { void load(); }, [load]);
  return { packages, loading, reload: load };
}

function PackageManager({ passcode, notify }: { passcode: string; notify: (m: string) => void }) {
  const { packages, loading, reload } = usePackages();
  const [editing, setEditing] = useState<Package | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', duration_months: '1', price: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const startEdit = (p: Package | 'new') => { setEditing(p); setForm(p === 'new' ? { name: '', duration_months: '1', price: '', description: '' } : { name: p.name, duration_months: String(p.duration_months), price: String(p.price), description: p.description || '' }); };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true);
    const { error } = await supabase.rpc('admin_upsert_package', { p_passcode: passcode, p_id: editing === 'new' ? null : (editing as Package).id, p_name: form.name, p_duration_months: Number(form.duration_months), p_price: Number(form.price), p_description: form.description });
    setSaving(false);
    if (error) { notify('Could not save that package.'); return; }
    notify('Package saved.'); setEditing(null); void reload();
  };
  const remove = async (p: Package) => { if (!confirm(`Delete ${p.name}?`)) return; await supabase.rpc('admin_delete_package', { p_passcode: passcode, p_id: p.id }); notify(`${p.name} removed.`); void reload(); };
  const askAI = async () => {
    setAiLoading(true); setAiSuggestion('');
    const summary = packages.map(p => `${p.name}: ₹${p.price} for ${p.duration_months}mo`).join(', ');
    const { data, error } = await supabase.functions.invoke('ai-coach', { body: { passcode: adminPass(), prompt: `Current gym membership packages: ${summary}. Suggest pricing tweaks, a new package idea, or a promotional bundle to increase sign-ups and revenue. Keep it to 4-5 concise bullet points, India/INR context.` } });
    setAiLoading(false);
    const result = data as { configured?: boolean; ok?: boolean; text?: string; reason?: string } | null;
    if (error || !result) { setAiSuggestion("Could not reach the AI advisor right now — try again in a moment."); return; }
    if (result.configured === false) { setAiSuggestion("AI suggestions need a Gemini or Groq API key configured in Supabase → Project Settings → Edge Functions → Manage secrets. Once set, this gives real pricing/planning advice."); return; }
    if (result.ok === false || !result.text) { setAiSuggestion("The AI engine didn't respond this time — try again in a moment."); return; }
    setAiSuggestion(result.text);
  };
  return <>
    <div className="page-head"><div><p className="eyebrow">Ghost vault</p><h1 className="title">Packages</h1><p className="sub">These prices are what every invoice, walk-in join, and renewal actually charges — edit here and it applies everywhere.</p></div><button className="button primary" onClick={()=>startEdit('new')}><UserPlus size={15}/> New package</button></div>
    <div className="grid layout-2">
      <div className="card">
        <div className="card-title">Current packages <span>{packages.length}</span></div>
        {loading ? <div className="empty">Loading...</div> : packages.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Duration</th><th>Price</th><th></th></tr></thead><tbody>{packages.map(p => <tr key={p.id}><td><b>{p.name}</b><div className="muted">{p.description}</div></td><td>{p.duration_months}mo</td><td>{money(p.price)}</td><td style={{display:'flex',gap:6}}><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>startEdit(p)}><Settings size={13}/></button><button className="button ghost" style={{padding:'6px 8px'}} onClick={()=>remove(p)}><Trash2 size={13}/></button></td></tr>)}</tbody></table></div> : <div className="empty">No packages yet.</div>}
        {editing && <form onSubmit={save} className="form-grid" style={{marginTop:18,borderTop:'1px solid var(--line)',paddingTop:16}}>
          <div className="card-title" style={{gridColumn:'1 / -1',margin:0}}>{editing==='new'?'New package':'Edit package'}</div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Name</label><input required value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></div>
          <div className="field"><label>Duration (months)</label><input required type="number" value={form.duration_months} onChange={e=>setForm(f=>({...f,duration_months:e.target.value}))}/></div>
          <div className="field"><label>Price (₹)</label><input required type="number" value={form.price} onChange={e=>setForm(f=>({...f,price:e.target.value}))}/></div>
          <div className="field" style={{gridColumn:'1 / -1'}}><label>Description</label><input value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))}/></div>
          <div style={{gridColumn:'1 / -1',display:'flex',gap:10,justifyContent:'flex-end'}}><button type="button" className="button ghost" onClick={()=>setEditing(null)}>Cancel</button><button className="button primary" disabled={saving}>{saving?'Saving...':'Save'}</button></div>
        </form>}
      </div>
      <div className="card">
        <div className="card-title"><Sparkles size={16} color="var(--gold)"/> AI package advisor</div>
        <p className="muted" style={{fontSize:12,marginBottom:12}}>Get suggestions on pricing, bundles, or new package ideas based on what you currently offer.</p>
        <button className="button primary full" style={{width:'100%',justifyContent:'center'}} disabled={aiLoading} onClick={askAI}><Sparkles size={15}/> {aiLoading?'Thinking...':'Suggest improvements'}</button>
        {aiSuggestion && <div className="card" style={{marginTop:14,background:'#0c131e',whiteSpace:'pre-wrap',fontSize:13,lineHeight:1.6}}>{aiSuggestion}</div>}
      </div>
    </div>
  </>;
}
