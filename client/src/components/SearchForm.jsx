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
        // Fall through to backend /api/plan resolution if search endpoint failed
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
    <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pt-2">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-7 space-y-6"
      >
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-teal-700 bg-teal-50 px-2.5 py-1 rounded-full">
            Location Intelligence
          </span>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Where should you open next?
          </h1>
          <p className="text-sm text-slate-600">
            Split any city into zones, weigh local demand anchors against competitors, and spot
            gaps in competitor reviews.
          </p>
        </div>

        <div className="space-y-2.5">
          <label className="block text-sm font-semibold text-slate-800" htmlFor="biz-input">
            Business type
          </label>
          <input
            id="biz-input"
            type="text"
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value)}
            placeholder="e.g. cafe, dentist, pet clinic"
            className="w-full rounded-xl border border-slate-300 bg-slate-50/40 px-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
          />
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {QUICK_BUSINESSES.map((biz) => (
              <button
                key={biz}
                type="button"
                onClick={() => setBusinessType(biz)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                  businessType.toLowerCase() === biz
                    ? 'bg-teal-700 border-teal-700 text-white shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-teal-300 hover:text-teal-800'
                }`}
              >
                {biz}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-sm font-semibold text-slate-800">City, pincode, or map pin</span>
            <div className="inline-flex rounded-full border border-slate-200 p-0.5 bg-slate-100 text-xs">
              <button
                type="button"
                onClick={() => setLocationMode('city')}
                className={`px-3 py-1 rounded-full font-medium transition cursor-pointer ${
                  locationMode === 'city'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                City
              </button>
              <button
                type="button"
                onClick={() => setLocationMode('pincode')}
                className={`px-3 py-1 rounded-full font-medium transition cursor-pointer ${
                  locationMode === 'pincode'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pincode
              </button>
              <button
                type="button"
                onClick={() => setLocationMode('pin')}
                className={`px-3 py-1 rounded-full font-medium transition cursor-pointer ${
                  locationMode === 'pin'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Drop pin
              </button>
            </div>
          </div>

          {locationMode === 'city' && (
            <div className="space-y-2" ref={dropdownRef}>
              <div className="relative">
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
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/40 pl-3.5 pr-16 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {isSearchingCities && (
                    <span className="text-[11px] text-teal-700 font-medium">Searching…</span>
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
                      className="w-5 h-5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center text-sm font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>

                {showDropdown && (
                  <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-xl border border-slate-200 shadow-lg z-[600] max-h-60 overflow-y-auto divide-y divide-slate-100">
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
                                ? 'bg-teal-50 text-teal-900'
                                : isSelected
                                  ? 'bg-slate-50 text-slate-900'
                                  : 'hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{item.name}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {[item.state, item.country].filter(Boolean).join(', ') ||
                                  item.displayName}
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {item.center?.lat.toFixed(2)}, {item.center?.lng.toFixed(2)}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <div className="px-3.5 py-3 text-xs text-slate-500">
                        {isSearchingCities
                          ? 'Searching cities…'
                          : `No matching city found for "${city.trim()}". Try another spelling or use Drop pin.`}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {POPULAR_CITIES.map((c) => {
                  const active =
                    selectedCity?.name.toLowerCase() === c.name.toLowerCase();
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => applyCitySelection(c)}
                      className={`px-2.5 py-0.5 rounded-full border transition cursor-pointer ${
                        active
                          ? 'bg-teal-50 border-teal-400 text-teal-800 font-semibold'
                          : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-800'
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
            <div className="space-y-1.5">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit pincode (e.g. 302001, 302021)"
                className="w-full rounded-xl border border-slate-300 bg-slate-50/40 px-3.5 py-2.5 text-sm font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {JAIPUR_PINCODE_CHIPS.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      setPincode(item.code);
                      setPin({ lat: item.lat, lng: item.lng });
                    }}
                    className={`px-2 py-0.5 rounded-full border cursor-pointer ${
                      pincode === item.code
                        ? 'bg-teal-50 border-teal-400 text-teal-800 font-semibold'
                        : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    {item.code} · {item.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {locationMode === 'pin' && (
            <p className="text-xs text-slate-600">
              Click anywhere on the map below to move your target center pin.
            </p>
          )}

          <div className="space-y-1.5">
            <div className="h-56 rounded-xl overflow-hidden border border-slate-200">
              <MapContainer
                center={[activeCenter.lat, activeCenter.lng]}
                zoom={12}
                className="h-full w-full"
              >
                <TileLayer
                  attribution="&copy; OpenStreetMap contributors"
                  url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png"
                />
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
                      color: '#0f766e',
                      weight: 1.5,
                      dashArray: '5 4',
                      fillColor: '#14b8a6',
                      fillOpacity: 0.1,
                    }}
                  />
                )}
                <CircleMarker
                  center={[activeCenter.lat, activeCenter.lng]}
                  radius={9}
                  pathOptions={{ color: '#0f766e', fillColor: '#14b8a6', fillOpacity: 0.75 }}
                />
              </MapContainer>
            </div>
            <p className="text-xs text-slate-500 font-mono">
              {locationMode === 'pin'
                ? `Selected pin: ${pin.lat}, ${pin.lng} (~7 km × 7 km scan area)`
                : locationMode === 'city' && selectedCity
                  ? `Resolved city: ${selectedCity.displayName || selectedCity.name} (${selectedCity.center.lat.toFixed(4)}, ${selectedCity.center.lng.toFixed(4)})`
                  : `Preview map (${activeCenter.lat.toFixed(4)}, ${activeCenter.lng.toFixed(4)}) — click map anytime to drop a pin`}
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={isPlanning || isResolvingCity}
          className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold py-3 px-4 text-sm shadow-sm transition cursor-pointer"
        >
          {isResolvingCity
            ? 'Locating city…'
            : isPlanning
              ? 'AI Planner investigating anchors & queries…'
              : 'Generate AI Search Plan →'}
        </button>
      </form>

      <aside className="lg:col-span-5 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Pre-run Demo Picker
            </h3>
            <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
              0 credits
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Explore the interactive heatmap and shortlist immediately using pre-cached Jaipur
            data or contract fixtures.
          </p>
          <div className="space-y-2.5">
            {DEMO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectDemo(preset)}
                className="w-full text-left rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 p-3.5 transition cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 group-hover:text-teal-900">
                    {preset.label}
                  </span>
                  <span className="text-teal-700 text-xs font-semibold">Open →</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">{preset.description}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-teal-200/80 bg-teal-50/60 p-4 text-xs text-teal-900 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <span>💡</span> How scoring works
          </div>
          <p className="text-teal-800/90 leading-relaxed">
            Zones rank higher when demand anchors (colleges, offices) and competitor review
            volume are strong, competition saturation is moderate, and existing spots have
            quality gaps (&lt;4.0★).
          </p>
        </div>
      </aside>
    </div>
  );
}
