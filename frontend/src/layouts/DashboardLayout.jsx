import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { formatRoleLabel, useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import {
  IconAlert,
  IconBell,
  IconCertificate,
  IconChart,
  IconChevronLeft,
  IconChevronRight,
  IconDashboard,
  IconDocumentCheck,
  IconKey,
  IconLogout,
  IconMenu,
  IconSearch,
  IconSettings,
  IconShare,
  IconShield,
  IconTemplate,
  IconUsers,
} from '../components/common/Icons';

const ROLE_MENUS = {
  ADMIN: [
    { to: '/admin', label: 'Dashboard', icon: IconDashboard, end: true },
    { to: '/admin/users', label: 'Users & Roles', icon: IconUsers },
    { to: '/admin/certificates', label: 'Certificate Monitoring', icon: IconCertificate },
    { to: '/admin/verification-logs', label: 'Verification Logs', icon: IconDocumentCheck },
    { to: '/admin/failed-verifications', label: 'Failed Verifications', icon: IconAlert },
    { to: '/admin/analytics', label: 'Reports & Analytics', icon: IconChart },
    { to: '/admin/notifications', label: 'Notifications', icon: IconBell },
    { to: '/admin/settings', label: 'Settings', icon: IconSettings },
  ],
  ISSUER: [
    { to: '/issuer', label: 'Dashboard', icon: IconDashboard, end: true },
    { to: '/issuer/templates', label: 'Certificate Templates', icon: IconTemplate, end: true },
    { to: '/issuer/templates/new', label: 'Create Template', icon: IconTemplate, end: true },
    { to: '/issuer/issue', label: 'Issue Certificate', icon: IconCertificate, end: true },
    { to: '/issuer/credentials', label: 'Issued Certificates', icon: IconDocumentCheck },
    { to: '/issuer/revocation', label: 'Revocation Management', icon: IconAlert },
    { to: '/issuer/notifications', label: 'Notifications', icon: IconBell },
    { to: '/issuer/profile', label: 'Settings', icon: IconSettings },
  ],
  HOLDER: [
    { to: '/holder', label: 'Dashboard', icon: IconDashboard, end: true },
    { to: '/holder/certificates', label: 'My Certificates', icon: IconCertificate },
    { to: '/holder/share', label: 'Share Certificate', icon: IconDocumentCheck },
    { to: '/holder/shares', label: 'Sharing History', icon: IconShare },
    { to: '/holder/notifications', label: 'Notifications', icon: IconBell },
    { to: '/holder/profile', label: 'Profile', icon: IconSettings },
  ],
  VERIFIER: [
    { to: '/verifier', label: 'Dashboard', icon: IconDashboard, end: true },
    { to: '/verifier/verify', label: 'Verify Certificate', icon: IconDocumentCheck },
    { to: '/verifier/requests', label: 'Verification Requests', icon: IconShare },
    { to: '/verifier/history', label: 'Verification History', icon: IconChart },
    { to: '/verifier/notifications', label: 'Notifications', icon: IconBell },
    { to: '/verifier/profile', label: 'Profile', icon: IconSettings },
  ],
};

const HEADER_TITLES = {
  ADMIN: 'Institution Admin Portal',
  ISSUER: 'Examination Cell Issuer',
  HOLDER: 'Student Credential Wallet',
  VERIFIER: 'Verification Portal',
};

export function DashboardLayout() {
  const { user, logout, integrationMode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const navContainerRef = useRef(null);
  const itemRefs = useRef({});
  const [indicatorStyle, setIndicatorStyle] = useState({ top: 0, height: 0, opacity: 0 });

  const menuItems = ROLE_MENUS[user?.role] || [];
  const roleLower = (user?.role || 'holder').toLowerCase();

  useEffect(() => {
    let active = true;
    api
      .get('/notifications')
      .then((res) => {
        if (!active) return;
        setNotifications(res.data.items || []);
        setUnreadCount(res.data.unreadCount || 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname]);

  const measureActiveIndicator = useCallback(() => {
    const container = navContainerRef.current;
    if (!container) return;
    const activeEl = container.querySelector('[data-active="true"]');
    if (activeEl) {
      setIndicatorStyle({
        top: activeEl.offsetTop,
        height: activeEl.offsetHeight,
        opacity: 1,
      });
    } else {
      setIndicatorStyle((prev) => ({ ...prev, opacity: 0 }));
    }
  }, []);

  useLayoutEffect(() => {
    measureActiveIndicator();
  }, [location.pathname, collapsed, user?.role, measureActiveIndicator]);

  useEffect(() => {
    window.addEventListener('resize', measureActiveIndicator);
    return () => window.removeEventListener('resize', measureActiveIndicator);
  }, [measureActiveIndicator]);

  const handleGlobalSearch = (e) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) return;
    if (user.role === 'ADMIN') navigate(`/admin/certificates?search=${encodeURIComponent(q)}`);
    else if (user.role === 'ISSUER') navigate(`/issuer/credentials?search=${encodeURIComponent(q)}`);
    else if (user.role === 'HOLDER') navigate(`/holder/certificates?search=${encodeURIComponent(q)}`);
    else if (user.role === 'VERIFIER') navigate(`/verifier/history?search=${encodeURIComponent(q)}`);
  };

  const handleMarkRead = async (id) => {
    try {
      await api.patch(`/notifications/${id}/read`, {});
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.patch('/notifications/read-all', {});
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const isRouteActive = (item) => {
    if (item.end) return location.pathname === item.to;
    return location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
  };

  const renderNavLinks = (isDesktop = false) => {
    const showLabels = !isDesktop || !collapsed;
    return (
      <nav
        ref={isDesktop ? navContainerRef : null}
        className="relative flex-1 px-3 py-4 space-y-1 overflow-y-auto"
        aria-label="Portal Navigation"
      >
        {/* Sliding White Active Indicator */}
        {isDesktop && (
          <div
            aria-hidden="true"
            style={{
              transform: `translateY(${indicatorStyle.top}px)`,
              height: `${indicatorStyle.height}px`,
              opacity: indicatorStyle.opacity,
            }}
            className="pointer-events-none absolute left-3 right-3 top-0 rounded-[14px] bg-white shadow-card transition-all duration-[450ms] ease-[cubic-bezier(.22,.8,.24,1)]"
          />
        )}

        {menuItems.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              ref={(el) => {
                if (isDesktop) itemRefs.current[item.to] = el;
              }}
              data-active={active ? 'true' : 'false'}
              title={!showLabels ? item.label : undefined}
              onClick={() => setSidebarOpen(false)}
              className={`relative z-10 flex items-center ${
                showLabels ? 'gap-3 px-3.5' : 'justify-center px-0'
              } py-2.5 rounded-[14px] text-sm transition-colors duration-300 ease-[cubic-bezier(.22,.8,.24,1)] ${
                active
                  ? `${isDesktop ? 'text-[#0D3B3D]' : 'bg-white text-[#0D3B3D] shadow-card'} font-bold`
                  : 'text-[#CFE9E2] font-medium hover:bg-[#145457]/70 hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              {showLabels && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>
    );
  };

  const sidebarWidthClass = collapsed ? 'lg:w-[82px]' : 'lg:w-[248px]';
  const mainPaddingClass = collapsed ? 'lg:pl-[82px]' : 'lg:pl-[248px]';

  return (
    <div className="min-h-screen flex bg-[#EEF5F2] text-[#0D2B2C]">
      {/* Desktop Fixed Deep Teal Sidebar (248px / 82px collapsed) */}
      <aside
        className={`hidden lg:flex ${sidebarWidthClass} lg:flex-col lg:fixed lg:inset-y-0 sidebar-surface text-[#CFE9E2] z-30 transition-[width] duration-[400ms] ease-[cubic-bezier(.22,.8,.24,1)]`}
      >
        <div className="h-[74px] px-4 flex items-center justify-between border-b border-[#145457]">
          <Link to="/" className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[14px] bg-[#7FD8C4] text-[#0D2B2C] flex items-center justify-center shrink-0">
              <IconShield className="w-5 h-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="font-display text-base font-bold text-white leading-tight truncate">ProCertify</p>
                <p className="text-[11px] text-[#7FA9A3] truncate">BCovrin & Indy</p>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-xl text-[#CFE9E2] hover:bg-[#145457] hover:text-white transition"
          >
            {collapsed ? <IconChevronRight className="w-4 h-4" /> : <IconChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {renderNavLinks(true)}

        <div className="p-3.5 border-t border-[#145457]">
          <div className={`rounded-[16px] bg-[#145457] p-3 text-xs ${collapsed ? 'flex justify-center' : ''}`}>
            {collapsed ? (
              <div className="w-8 h-8 rounded-full bg-[#7FD8C4] text-[#0D2B2C] font-display font-bold flex items-center justify-center">
                {user?.fullName?.charAt(0)?.toUpperCase() || 'P'}
              </div>
            ) : (
              <>
                <p className="font-semibold text-white">{formatRoleLabel(user?.role)} Portal</p>
                <p className="text-[#7FA9A3] truncate mt-0.5 font-mono text-[11px]">{user?.did || 'DID Enrolled'}</p>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#0D2B2C]/50 backdrop-blur-[1px]" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-[248px] max-w-[85vw] sidebar-surface text-[#CFE9E2] flex flex-col z-10">
            <div className="h-[74px] px-5 flex items-center justify-between border-b border-[#145457]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#7FD8C4] text-[#0D2B2C] flex items-center justify-center">
                  <IconShield className="w-5 h-5" />
                </div>
                <span className="font-display font-bold text-white">ProCertify</span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="text-[#CFE9E2] hover:text-white p-1.5 rounded-lg hover:bg-[#145457]"
                aria-label="Close sidebar"
              >
                ✕
              </button>
            </div>
            {renderNavLinks(false)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className={`flex-1 ${mainPaddingClass} flex flex-col min-w-0 transition-[padding] duration-[400ms] ease-[cubic-bezier(.22,.8,.24,1)]`}>
        <header className="sticky top-0 z-20 h-[74px] bg-[#EEF5F2]/90 backdrop-blur-md border-b border-[#D6E5E0] px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl text-[#0D2B2C] bg-white border border-[#D6E5E0] hover:bg-[#DCF5EE]"
              aria-label="Open navigation menu"
            >
              <IconMenu />
            </button>
            <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display text-base sm:text-lg font-bold text-[#0D2B2C] truncate">
                {HEADER_TITLES[user?.role] || 'Dashboard'}
              </h1>
              {integrationMode === 'development_mock' && (
                <span className="inline-block text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-[#FFE6DF] text-[#C2401F] border border-[#FF6B4A]/35">
                  DEV SIMULATED ADAPTER
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <form onSubmit={handleGlobalSearch} className="hidden md:flex items-center relative">
              <IconSearch className="w-4 h-4 text-[#5F7A78] absolute left-3.5 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search certificate or student..."
                className="pc-input pl-10 pr-4 py-2 w-64 xl:w-72 text-sm"
              />
            </form>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((p) => !p);
                  setProfileOpen(false);
                }}
                aria-label="Notifications"
                className="relative p-2.5 rounded-[12px] bg-white border border-[#D6E5E0] text-[#5F7A78] hover:text-[#0D2B2C] hover:border-[#145457] transition"
              >
                <IconBell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#FF6B4A] text-[#0D2B2C] text-[10px] font-bold flex items-center justify-center border-2 border-[#EEF5F2]">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="animate-toast absolute right-0 mt-2 w-80 bg-white border border-[#D6E5E0] rounded-[20px] shadow-elevated z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#D6E5E0] flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-[#0D2B2C]">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs font-semibold text-[#0B7A60] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#D6E5E0]">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-[#5F7A78] p-5 text-center">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 6).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleMarkRead(n.id)}
                          className={`w-full text-left px-4 py-3 hover:bg-[#EEF5F2]/70 transition ${
                            n.is_read ? 'opacity-70' : 'bg-[#DCF5EE]/45'
                          }`}
                        >
                          <p className="text-xs font-semibold text-[#0D2B2C]">{n.title}</p>
                          <p className="text-xs text-[#5F7A78] mt-0.5">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="px-4 py-2.5 border-t border-[#D6E5E0] bg-[#EEF5F2]/60 text-center">
                    <Link
                      to={`/${roleLower}/notifications`}
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-bold text-[#0D3B3D] hover:underline"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Profile dropdown with Mint Green Circular Avatar */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((p) => !p);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2.5 pl-1.5 pr-3 py-1.5 rounded-[14px] bg-white border border-[#D6E5E0] hover:border-[#145457] transition"
              >
                <div className="w-8 h-8 rounded-full bg-[#7FD8C4] text-[#0D2B2C] font-display text-xs font-bold flex items-center justify-center shrink-0">
                  {user?.fullName?.charAt(0)?.toUpperCase() || 'U'}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-bold text-[#0D2B2C] leading-tight">{user?.fullName}</p>
                  <p className="text-[11px] text-[#5F7A78]">{formatRoleLabel(user?.role)}</p>
                </div>
              </button>

              {profileOpen && (
                <div className="animate-toast absolute right-0 mt-2 w-64 bg-white border border-[#D6E5E0] rounded-[20px] shadow-elevated z-40 p-2">
                  <div className="px-3 py-2.5 border-b border-[#D6E5E0] mb-1">
                    <p className="text-xs font-bold text-[#0D2B2C]">{user?.fullName}</p>
                    <p className="text-xs text-[#5F7A78] truncate">{user?.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      const base =
                        user.role === 'ADMIN'
                          ? '/admin/settings'
                          : `/${user.role.toLowerCase()}/profile`;
                      navigate(base);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-[#0D2B2C] hover:bg-[#EEF5F2] rounded-xl transition"
                  >
                    <IconKey className="w-4 h-4 text-[#5F7A78]" /> Identity & Profile
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-semibold text-[#C2401F] hover:bg-[#FFE6DF] rounded-xl transition"
                  >
                    <IconLogout className="w-4 h-4" /> Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:pt-[30px] lg:px-[40px] lg:pb-[50px] max-w-[1440px] w-full mx-auto">
          <div key={location.pathname} className="animate-page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
