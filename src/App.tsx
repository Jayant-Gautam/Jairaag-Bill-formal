import LatestBills from './components/LatestBills';
import InvoiceForm from './components/InvoiceForm';
import { Routes, Route, Link, NavLink, useLocation } from 'react-router-dom';
import UpdateStock from './components/updateStock';
import History from './components/History';
import { useState } from 'react';
import { companies, Company, formalBilling, informalBilling } from './lib/billing';
import { ArrowRight, Download, FileText, Receipt, Boxes, History as Clock } from 'lucide-react';
import logo from './assets/jairaag.png';

export default function App() {
  const [company, setCompany] = useState<Company>(() =>
    localStorage.getItem('issuer') === 'JAIRAAG HERBALS' ? 'JAIRAAG HERBALS' : 'M/s A.D. TRADERS',
  );
  const { pathname, search } = useLocation();
  return (
    <>
      <header className="bg-white border-b">
        <div className="mx-auto max-w-5xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/"
            aria-label="Billing home"
            className="flex items-center gap-3 font-semibold tracking-tight"
          >
            <img src={logo} alt="Jairaag" className="w-12" />
            Billing desk
          </Link>
          <nav className="flex w-full sm:w-auto justify-between gap-1 text-xs sm:text-sm font-medium">
            {[
              ['/invoice', 'Formal'],
              ['/informal', 'Informal'],
              ['/latest', 'Latest'],
              ['/history', 'History'],
              ['/update-stock', 'Inventory'],
            ].map(([path, label]) => (
              <NavLink
                key={path}
                aria-label={
                  path === '/history' ? 'Bill history' : path === '/latest' ? 'Latest bills' : label
                }
                to={path}
                className={({ isActive }) =>
                  'rounded-lg px-1 py-2 sm:px-3 ' +
                  (isActive ? 'bg-emerald-900 text-white' : 'hover:bg-emerald-50')
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <Routes>
        <Route
          path="/"
          element={
            <main className="shell">
              <h1>New bill</h1>
              <p className="text-slate-600">Choose a billing type. Each has its own stock balance.</p>
              <div className="flex flex-wrap gap-3">
                <Link className="secondary" to="/latest">
                  Edit or download latest bills
                </Link>
                <a className="secondary gap-2" href={logo} download="JAIRAAG-logo.png">
                  <Download size={16} aria-hidden="true" />
                  Download JAIRAAG logo
                </a>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <section className="panel flex flex-col gap-4">
                  <FileText className="text-emerald-700" />
                  <h2>Formal billing</h2>
                  <label>
                    Invoice issuer
                    <select
                      className="field mt-1"
                      value={company}
                      onChange={(e) => {
                        setCompany(e.target.value as Company);
                        localStorage.setItem('issuer', e.target.value);
                      }}
                    >
                      {Object.keys(companies).map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <Link className="primary mt-auto" to="/invoice">
                    Create formal invoice <ArrowRight size={18} />
                  </Link>
                </section>
                <section className="panel flex flex-col gap-4">
                  <Receipt className="text-emerald-700" />
                  <h2>Informal billing</h2>
                  <p className="text-slate-600">JAIRAAG HERBALS</p>
                  <p className="text-sm">Choose whether to deduct stock on each bill.</p>
                  <Link className="primary mt-auto" to="/informal">
                    Create informal bill <ArrowRight size={18} />
                  </Link>
                </section>
                <Link className="panel flex gap-3 font-semibold hover:border-emerald-600" to="/history">
                  <Clock />
                  Formal bill history
                </Link>
                <Link
                  className="panel flex gap-3 font-semibold hover:border-emerald-600"
                  to="/update-stock"
                >
                  <Boxes />
                  Update inventory
                </Link>
              </div>
            </main>
          }
        />
        <Route
          path="/invoice"
          element={<InvoiceForm key={pathname + search} company={company} workflow={formalBilling} />}
        />
        <Route
          path="/informal"
          element={
            <InvoiceForm key={pathname + search} company="JAIRAAG HERBALS" workflow={informalBilling} />
          }
        />
        <Route path="/latest" element={<LatestBills />} />
        <Route path="/history" element={<History />} />
        <Route path="/update-stock" element={<UpdateStock />} />
      </Routes>
    </>
  );
}
