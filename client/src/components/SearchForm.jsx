import { useEffect, useRef, useState } from 'react';
import {
  CircleMarker,
  MapContainer,
  Rectangle,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import { DEMO_PRESETS } from '../data/fixtures.js';

const QUICK_BUSINESSES = ['cafe', 'dentist', 'pet clinic', 'restaurant', 'gym', 'pharmacy'];

const POPULAR_CITIES = [
  {
    name: 'Jaipur',
    displayName: 'Jaipur, Rajasthan, India',
    state: 'Rajasthan',
    country: 'India',
    center: { lat: 26.9124, lng: 75.7873 },
    bbox: { south: 26.82, west: 75.7, north: 26.99, east: 75.88 },
  },
  {
    name: 'Bengaluru',
    displayName: 'Bengaluru, Karnataka, India',
    state: 'Karnataka',
    country: 'India',
    center: { lat: 12.9716, lng: 77.5946 },
    bbox: { south: 12.88, west: 77.5, north: 13.06, east: 77.7 },
  },
  {
    name: 'Mumbai',
    displayName: 'Mumbai, Maharashtra, India',
    state: 'Maharashtra',
    country: 'India',
    center: { lat: 19.076, lng: 72.8777 },
    bbox: { south: 18.92, west: 72.8, north: 19.22, east: 72.97 },
  },
  {
    name: 'Delhi',
    displayName: 'Delhi, Delhi, India',
    state: 'Delhi',
    country: 'India',
    center: { lat: 28.6139, lng: 77.209 },
    bbox: { south: 28.52, west: 77.1, north: 28.7, east: 77.32 },
  },
  {
    name: 'Pune',
    displayName: 'Pune, Maharashtra, India',
    state: 'Maharashtra',
    country: 'India',
    center: { lat: 18.5204, lng: 73.8567 },
    bbox: { south: 18.45, west: 73.77, north: 18.6, east: 73.94 },
  },
  {
    name: 'Hyderabad',
    displayName: 'Hyderabad, Telangana, India',
    state: 'Telangana',
    country: 'India',
    center: { lat: 17.385, lng: 78.4867 },
    bbox: { south: 17.3, west: 78.38, north: 17.48, east: 78.57 },
  },
  {
    name: 'Chennai',
    displayName: 'Chennai, Tamil Nadu, India',
    state: 'Tamil Nadu',
    country: 'India',
    center: { lat: 13.0827, lng: 80.2707 },
    bbox: { south: 13.0016, west: 80.1877, north: 13.1638, east: 80.3537 },
  },
  {
    name: 'Kolkata',
    displayName: 'Kolkata, West Bengal, India',
    state: 'West Bengal',
    country: 'India',
    center: { lat: 22.5726, lng: 88.3639 },
    bbox: { south: 22.4915, west: 88.2761, north: 22.6537, east: 88.4517 },
  },
];

const JAIPUR_PINCODE_CHIPS = [
  { code: '302001', name: 'C-Scheme', lat: 26.9025, lng: 75.7955 },
  { code: '302021', name: 'Vaishali Nagar', lat: 26.912, lng: 75.743 },
  { code: '302017', name: 'Malviya Nagar', lat: 26.854, lng: 75.824 },
  { code: '302020', name: 'Mansarovar', lat: 26.856, lng: 75.768 },
];

const DEMO_ACCENTS = [
  { dot: 'bg-violet-400', text: 'text-violet-400 group-hover:text-violet-300' },
  { dot: 'bg-[#00f090]', text: 'text-[#00f090] group-hover:text-emerald-300' },
  { dot: 'bg-indigo-400', text: 'text-indigo-400 group-hover:text-indigo-300' },
];

function PinClickLayer({ onPick }) {
  useMapEvents({
    click(e) {
      onPick({
        lat: Number(e.latlng.lat.toFixed(5)),
        lng: Number(e.latlng.lng.toFixed(5)),
      });
    },
  });
  return null;
}

function PreviewMapSync({ bbox, center }) {
  const map = useMap();
  const bboxKey = bbox
    ? `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`
    : '';
  const centerLat = center?.lat;
  const centerLng = center?.lng;

  useEffect(() => {
    if (bbox) {
      map.fitBounds(
        [
          [bbox.south, bbox.west],
          [bbox.north, bbox.east],
        ],
        { padding: [20, 20], maxZoom: 13 },
      );
    } else if (typeof centerLat === 'number' && typeof centerLng === 'number') {
      map.setView([centerLat, centerLng], 12);
    }
  }, [map, bboxKey, centerLat, centerLng]);

  return null;
}

export default function SearchForm({ onContinue, onSelectDemo, isPlanning }) {
  const [businessType, setBusinessType] = useState('cafe');
  const [locationMode, setLocationMode] = useState('city');
  const [city, setCity] = useState('Jaipur');
  const [selectedCity, setSelectedCity] = useState(POPULAR_CITIES[0]);
  const [citySuggestions, setCitySuggestions] = useState(POPULAR_CITIES.slice(0, 6));
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [isSearchingCities, setIsSearchingCities] = useState(false);
  const [isResolvingCity, setIsResolvingCity] = useState(false);
  const [pincode, setPincode] = useState('302001');
  const [pin, setPin] = useState({ lat: 26.9124, lng: 75.7873 });
  const [previewLayer, setPreviewLayer] = useState('dark');
  const [error, setError] = useState('');
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (locationMode !== 'city') return;
    const trimmed = city.trim();
    if (!trimmed) {
      setCitySuggestions(POPULAR_CITIES.slice(0, 6));
      setIsSearchingCities(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearchingCities(true);
      try {
        const res = await fetch(
          `/api/geocode/search?q=${encodeURIComponent(trimmed)}&limit=6`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error('City search unavailable');
        const data = await res.json();
        setCitySuggestions(Array.isArray(data.results) ? data.results : []);
      } catch (err) {
        if (err.name === 'AbortError') return;
        const q = trimmed.toLowerCase();
        setCitySuggestions(
          POPULAR_CITIES.filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              c.displayName.toLowerCase().includes(q),
          ).slice(0, 6),
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingCities(false);
        }
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [city, locationMode]);

  function applyCitySelection(item) {
    setCity(item.name);
    setSelectedCity(item);
    if (item.center) {
      setPin(item.center);
    }
    setShowDropdown(false);
    setHighlightedIdx(-1);
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!businessType.trim()) {
      setError('Enter a business type (e.g. cafe, dentist, pet clinic).');
      return;
    }

    if (locationMode === 'city') {
      const cleanCity = city.trim();
      if (!cleanCity) {
        setError('Enter or select a city name, or switch to Pincode / Drop pin.');
        return;
      }

      if (selectedCity && selectedCity.name.toLowerCase() === cleanCity.toLowerCase()) {
        setError('');
        onContinue({
          businessType: businessType.trim(),
          city: selectedCity.displayName || selectedCity.name,
          pincode: '',
          center: selectedCity.center,
          bbox: selectedCity.bbox,
        });
        return;
      }

      setIsResolvingCity(true);
      setError('');
      try {
        const res = await fetch(
          `/api/geocode/search?q=${encodeURIComponent(cleanCity)}&limit=1`,
        );
        if (res.ok) {
          const data = await res.json();
          const match = data.results?.[0];
          if (!match) {
            setError(
              `Could not find "${cleanCity}". Pick a city from the suggestions, or use Pincode / Drop pin.`,
            );
            return;
          }
          applyCitySelection(match);
          onContinue({
            businessType: businessType.trim(),
            city: match.displayName || match.name,
            pincode: '',
            center: match.center,
            bbox: match.bbox,
          });
          return;
        }
      } catch {
        // Fall through to backend /api/plan resolution
      } finally {
        setIsResolvingCity(false);
      }

      onContinue({
        businessType: businessType.trim(),
        city: cleanCity,
        pincode: '',
        center: null,
        bbox: null,
      });
      return;
    }

    if (locationMode === 'pincode' && !/^\d{6}$/.test(pincode.trim())) {
      setError('Enter a valid 6-digit Indian pincode (e.g. 302001).');
      return;
    }

    setError('');
    onContinue({
      businessType: businessType.trim(),
      city: '',
      pincode: locationMode === 'pincode' ? pincode.trim() : '',
      center: locationMode === 'pin' ? pin : null,
      bbox: null,
    });
  }

  const activeBbox = locationMode === 'city' && selectedCity?.bbox ? selectedCity.bbox : null;
  const activeCenter = locationMode === 'city' && selectedCity?.center ? selectedCity.center : pin;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start pt-2">
      {/* LEFT COLUMN: Search & Location Intelligence Console */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-[#0b0d13]/85 backdrop-blur-2xl border border-white/[0.12] rounded-2xl p-6 sm:p-8 shadow-[0_24px_70px_rgba(0,0,0,0.7),0_0_50px_rgba(157,114,255,0.08)] relative overflow-hidden space-y-6"
      >
        <div className="absolute top-0 left-12 right-12 h-px bg-gradient-to-r from-transparent via-violet-400/60 to-transparent" />

        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 text-[11px] font-bold uppercase tracking-wider">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00f090] animate-pulse shadow-[0_0_6px_#00f090]" />
            Location Intelligence
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white leading-tight">
            Where should you <span className="font-serif-italic font-normal text-violet-300">open next?</span>
          </h1>
          <p className="text-sm text-gray-400 leading-relaxed max-w-xl">
            Split any city into zones, weigh local demand anchors against competitors, and spot
            gaps in competitor reviews.
          </p>
        </div>

        {/* 1. Business Type */}
        <div className="space-y-2.5">
          <label
            className="text-xs font-semibold text-gray-200 tracking-wide flex items-center justify-between"
            htmlFor="biz-input"
          >
            <span>Business type</span>
            <span className="text-[11px] font-normal text-gray-400">Target retail vertical</span>
          </label>
          <div className="relative flex items-center">
            <span className="material-symbols-outlined absolute left-3.5 text-gray-400 text-[19px] pointer-events-none">
              storefront
            </span>
            <input
              id="biz-input"
              type="text"
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value)}
              placeholder="e.g. cafe, dentist, pet clinic"
              className="w-full bg-[#12141c]/90 border border-white/[0.14] focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25 rounded-xl py-2.5 pl-10 pr-4 text-sm text-white placeholder-gray-500 outline-none transition"
            />
          </div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {QUICK_BUSINESSES.map((biz) => {
              const active = businessType.toLowerCase() === biz;
              return (
                <button
                  key={biz}
                  type="button"
                  onClick={() => setBusinessType(biz)}
                  className={`px-3 py-1 rounded-full text-xs transition cursor-pointer ${
                    active
                      ? 'font-semibold bg-violet-600 text-white shadow-md shadow-violet-600/30'
                      : 'font-medium bg-white/[0.05] hover:bg-white/[0.1] text-gray-300 border border-white/[0.08]'
                  }`}
                >
                  {biz}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. City, Pincode, or Drop Pin */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-gray-200 tracking-wide">
              City, pincode, or map pin
            </span>
            <div className="inline-flex items-center bg-[#090b10] border border-white/[0.08] rounded-full p-0.5 gap-0.5">
              {[
                ['city', 'City'],
                ['pincode', 'Pincode'],
                ['pin', 'Drop pin'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLocationMode(key)}
                  className={`px-3 py-0.5 rounded-full text-[11px] transition cursor-pointer ${
                    locationMode === key
                      ? 'font-semibold bg-violet-600 text-white'
                      : 'font-medium text-gray-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {locationMode === 'city' && (
            <div className="space-y-2" ref={dropdownRef}>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-violet-400 text-[19px] pointer-events-none">
                  location_on
                </span>
                <input
                  type="text"
                  role="combobox"
                  aria-expanded={showDropdown}
                  aria-autocomplete="list"
                  aria-label="Search city"
                  value={city}
                  onFocus={() => setShowDropdown(true)}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setCity(nextVal);
                    setShowDropdown(true);
                    setHighlightedIdx(-1);
                    setError('');
                    if (
                      selectedCity &&
                      selectedCity.name.toLowerCase() !== nextVal.trim().toLowerCase()
                    ) {
                      setSelectedCity(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (!showDropdown || citySuggestions.length === 0) return;
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedIdx((idx) => (idx + 1) % citySuggestions.length);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedIdx((idx) =>
                        idx <= 0 ? citySuggestions.length - 1 : idx - 1,
                      );
                    } else if (e.key === 'Enter' && highlightedIdx >= 0) {
                      e.preventDefault();
                      applyCitySelection(citySuggestions[highlightedIdx]);
                    } else if (e.key === 'Escape') {
                      setShowDropdown(false);
                    }
                  }}
                  placeholder="Search any city (e.g. Chennai, Kochi, Indore, London)"
                  className="w-full bg-[#12141c]/90 border border-white/[0.14] focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25 rounded-xl py-2.5 pl-10 pr-20 text-sm text-white placeholder-gray-500 outline-none transition"
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {isSearchingCities && (
                    <span className="text-[11px] text-[#00f090] font-medium">Searching…</span>
                  )}
                  {city && (
                    <button
                      type="button"
                      aria-label="Clear city"
                      onClick={() => {
                        setCity('');
                        setSelectedCity(null);
                        setShowDropdown(true);
                      }}
                      className="text-gray-400 hover:text-white transition cursor-pointer flex items-center"
                    >
                      <span className="material-symbols-outlined text-[17px]">close</span>
                    </button>
                  )}
                </div>

                {showDropdown && (
                  <div className="absolute left-0 right-0 mt-1.5 bg-[#0e111a]/95 backdrop-blur-xl rounded-xl border border-white/[0.14] shadow-2xl z-[600] max-h-60 overflow-y-auto divide-y divide-white/[0.06]">
                    {citySuggestions.length > 0 ? (
                      citySuggestions.map((item, idx) => {
                        const isHighlighted = idx === highlightedIdx;
                        const isSelected =
                          selectedCity &&
                          selectedCity.name === item.name &&
                          selectedCity.country === item.country;
                        return (
                          <button
                            key={`${item.name}-${item.center?.lat}-${item.center?.lng}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              applyCitySelection(item);
                            }}
                            className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                              isHighlighted
                                ? 'bg-violet-500/20 text-white'
                                : isSelected
                                  ? 'bg-white/[0.07] text-white'
                                  : 'hover:bg-white/[0.05] text-gray-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{item.name}</div>
                              <div className="text-[11px] text-gray-400 truncate">
                                {[item.state, item.country].filter(Boolean).join(', ') ||
                                  item.displayName}
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-gray-400 shrink-0">
                              {item.center?.lat.toFixed(2)}, {item.center?.lng.toFixed(2)}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <div className="px-3.5 py-3 text-xs text-gray-400">
                        {isSearchingCities
                          ? 'Searching cities…'
                          : `No matching city found for "${city.trim()}". Try another spelling or use Drop pin.`}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {POPULAR_CITIES.map((c) => {
                  const active =
                    selectedCity?.name.toLowerCase() === c.name.toLowerCase();
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => applyCitySelection(c)}
                      className={`px-2.5 py-1 rounded-full text-[11px] transition cursor-pointer ${
                        active
                          ? 'font-semibold bg-violet-600 text-white shadow-md shadow-violet-600/25'
                          : 'font-medium bg-white/[0.05] hover:bg-white/[0.1] text-gray-300 border border-white/[0.08]'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {locationMode === 'pincode' && (
            <div className="space-y-2">
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-violet-400 text-[19px] pointer-events-none">
                  pin_drop
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit pincode (e.g. 302001, 302021)"
                  className="w-full bg-[#12141c]/90 border border-white/[0.14] focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25 rounded-xl py-2.5 pl-10 pr-4 text-sm font-mono text-white placeholder-gray-500 outline-none transition"
                />
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {JAIPUR_PINCODE_CHIPS.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      setPincode(item.code);
                      setPin({ lat: item.lat, lng: item.lng });
                    }}
                    className={`px-2.5 py-0.5 rounded-full border cursor-pointer transition ${
                      pincode === item.code
                        ? 'bg-violet-600 border-violet-500 text-white font-semibold'
                        : 'bg-white/[0.05] border-white/[0.08] text-gray-300 hover:bg-white/[0.1]'
                    }`}
                  >
                    {item.code} · {item.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {locationMode === 'pin' && (
            <p className="text-xs text-gray-400">
              Click anywhere on the dark vector map below to drop your target center pin.
            </p>
          )}

          {/* 3. Real Leaflet Map Preview */}
          <div className="space-y-1.5">
            <div className="relative h-60 rounded-xl overflow-hidden border border-white/[0.12] bg-[#07090e] shadow-xl">
              <div className="absolute top-2.5 left-12 z-[1001] inline-flex rounded-full bg-[#0b0e16]/92 backdrop-blur-xl shadow-lg border border-white/[0.14] p-0.5 text-[11px]">
                {[
                  ['dark', 'Dark'],
                  ['map', 'Street'],
                  ['satellite', 'Satellite'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreviewLayer(key)}
                    className={`px-2.5 py-0.5 rounded-full font-semibold transition cursor-pointer ${
                      previewLayer === key
                        ? 'bg-[#00f090] text-[#00210f]'
                        : 'text-gray-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <MapContainer
                center={[activeCenter.lat, activeCenter.lng]}
                zoom={12}
                className="h-full w-full"
              >
                {previewLayer === 'dark' ? (
                  <TileLayer
                    key="preview-dark"
                    attribution="&copy; OpenStreetMap &copy; CARTO"
                    url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                  />
                ) : previewLayer === 'map' ? (
                  <TileLayer
                    key="preview-street"
                    attribution="&copy; OpenStreetMap contributors"
                    url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png"
                  />
                ) : (
                  <TileLayer
                    key="preview-google-sat"
                    attribution="&copy; Google"
                    subdomains={['0', '1', '2', '3']}
                    url="https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}"
                  />
                )}
                <PreviewMapSync bbox={activeBbox} center={activeCenter} />
                <PinClickLayer
                  onPick={(nextPin) => {
                    setPin(nextPin);
                    setSelectedCity(null);
                    setLocationMode('pin');
                  }}
                />
                {activeBbox && (
                  <Rectangle
                    bounds={[
                      [activeBbox.south, activeBbox.west],
                      [activeBbox.north, activeBbox.east],
                    ]}
                    pathOptions={{
                      color: '#00f090',
                      weight: 1.5,
                      dashArray: '5 4',
                      fillColor: '#00f090',
                      fillOpacity: 0.08,
                    }}
                  />
                )}
                <CircleMarker
                  center={[activeCenter.lat, activeCenter.lng]}
                  radius={8}
                  pathOptions={{
                    color: '#07090e',
                    fillColor: '#00f090',
                    fillOpacity: 0.95,
                    weight: 2,
                  }}
                />
              </MapContainer>

              <div className="pointer-events-none absolute top-2.5 right-3 z-[1001] px-2.5 py-1 rounded-md bg-[#0e111a]/85 border border-white/[0.1] text-[10px] font-mono text-gray-300 backdrop-blur-md flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-violet-400" />
                <span>
                  {activeCenter.lat.toFixed(4)}° N, {activeCenter.lng.toFixed(4)}° E
                </span>
              </div>

              <div className="pointer-events-none absolute bottom-3 left-3 z-[1001] px-3 py-1 rounded-full bg-[#0b0e16]/90 border border-white/[0.1] text-[11px] font-medium text-emerald-300 flex items-center gap-1.5 backdrop-blur-md">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00f090]" />
                <span>
                  {locationMode === 'pin'
                    ? `Pinned (${pin.lat}, ${pin.lng})`
                    : locationMode === 'city' && selectedCity
                      ? `${selectedCity.name} · 9-Zone Target Ready`
                      : 'Click map anytime to drop pin'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={isPlanning || isResolvingCity}
          className="w-full py-3.5 px-6 rounded-xl bg-white hover:bg-gray-100 disabled:opacity-60 text-[#07090e] font-bold text-sm sm:text-base flex items-center justify-center gap-2 shadow-[0_4px_25px_rgba(255,255,255,0.18)] transition cursor-pointer group"
        >
          <span>
            {isResolvingCity
              ? 'Locating city…'
              : isPlanning
                ? 'AI Planner investigating anchors & queries…'
                : 'Generate AI Search Plan'}
          </span>
          <span className="material-symbols-outlined text-[19px] group-hover:translate-x-1 transition-transform">
            arrow_forward
          </span>
        </button>
      </form>

      {/* RIGHT COLUMN: Pre-Run Demo Picker & Methodology */}
      <aside className="lg:col-span-5 flex flex-col gap-6">
        <div className="bg-[#0b0d13]/85 backdrop-blur-2xl border border-white/[0.12] rounded-2xl p-6 shadow-[0_24px_60px_rgba(0,0,0,0.65)] space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-violet-400 text-[18px]">
                play_circle
              </span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-200">
                Pre-run Demo Picker
              </h3>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-semibold text-[11px]">
              0 credits
            </span>
          </div>
          <p className="text-xs text-gray-400 leading-relaxed">
            Explore the interactive heatmap and shortlist immediately using pre-cached Jaipur
            data or contract fixtures.
          </p>
          <div className="space-y-3">
            {DEMO_PRESETS.map((preset, idx) => {
              const accent = DEMO_ACCENTS[idx % DEMO_ACCENTS.length];
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectDemo(preset)}
                  className="w-full text-left bg-[#12151f]/85 hover:bg-[#181c2a] border border-white/[0.08] hover:border-violet-500/50 rounded-xl p-4 transition-all duration-200 flex items-start justify-between gap-3 cursor-pointer group"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accent.dot}`} />
                      <span className="text-[13.5px] font-semibold text-white group-hover:text-violet-200 transition-colors">
                        {preset.label}
                      </span>
                    </div>
                    <div className="text-xs text-gray-400 leading-snug pl-3">
                      {preset.description}
                    </div>
                  </div>
                  <div className={`shrink-0 flex items-center gap-1 text-xs font-semibold pt-0.5 ${accent.text}`}>
                    <span>Open</span>
                    <span className="material-symbols-outlined text-[15px] group-hover:translate-x-1 transition-transform">
                      arrow_forward
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-[#0b0d13]/85 backdrop-blur-2xl border border-white/[0.12] rounded-2xl p-5 shadow-lg space-y-2">
          <div className="flex items-center gap-2 text-amber-300">
            <span className="material-symbols-outlined text-[19px]">lightbulb</span>
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              How scoring works
            </h3>
          </div>
          <p className="text-xs text-gray-300 leading-relaxed">
            Zones rank higher when <strong className="text-white">demand anchors</strong>{' '}
            (colleges, offices) and competitor review volume are strong, competition saturation
            is moderate, and existing spots have quality gaps (
            <span className="text-amber-300 font-semibold">&lt;4.0★</span>).
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-black/60 border border-white/[0.09] shadow-lg space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-gray-400">
            <span className="font-medium flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#00f090] animate-ping" />
              TELEMETRY PROBE · JAIPUR METRO
            </span>
            <span className="font-bold text-[#00f090] text-xs">87 / 100 · HIGH VIABILITY</span>
          </div>
          <div className="grid grid-cols-12 gap-1.5 h-6 items-end">
            {[35, 48, 58, 70, 82, 94, 100, 88, 72, 60, 42, 30].map((h, i) => (
              <div
                key={i}
                style={{ height: `${h}%` }}
                className={`rounded-xs ${
                  i >= 5 && i <= 7
                    ? 'bg-[#00f090] shadow-[0_0_8px_#00f090]'
                    : 'bg-white/15'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center justify-between text-[10px] text-gray-500 pt-1 border-t border-white/[0.06]">
            <span>Anchor Weight: 60% Footfall / 40% Reviews</span>
            <span>Open-Late Gap Detection Active</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
