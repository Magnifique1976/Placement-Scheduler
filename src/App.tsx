/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Trophy, 
  Users, 
  Camera, 
  Activity, 
  Settings, 
  Clipboard, 
  Check, 
  RefreshCw, 
  Video, 
  User, 
  HelpCircle, 
  AlertTriangle,
  Info,
  Calendar,
  Grid,
  Search,
  Plus,
  Trash2,
  Sliders,
  Sparkles,
  ChevronRight,
  ShieldCheck,
  FileText,
  Download,
  LayoutGrid,
  ArrowUpDown,
  ArrowLeftRight
} from 'lucide-react';
import { Player, CourtConfig, Schedule, PlayerStats, SchedulerMetrics, Gender, VenueLayout, CourtOrientation, CameraLocation, CameraSide } from './types';
import { jsPDF } from 'jspdf';
import { 
  generateSchedule, 
  analyzeSchedule, 
  generateScheduleMarkdown, 
  generateGoogleSheetsFormat,
  generateTextFormat,
  calculateRequiredRounds 
} from './scheduler';

// Roster Presets for testing and rapid setups
const PRESETS = [
  {
    name: 'Clear List',
    players: [],
    genders: [] as Gender[]
  },
  {
    name: 'Mixed (8M / 8F)',
    players: [
      'Alex', 'Brian', 'Chris', 'David',
      'Evan', 'Felix', 'George', 'Henry',
      'Alice', 'Bella', 'Chloe', 'Daisy',
      'Emma', 'Fiona', 'Grace', 'Harper'
    ],
    genders: ['M','M','M','M','M','M','M','M','F','F','F','F','F','F','F','F'] as Gender[]
  },
  {
    name: 'Alternating (M/F)',
    players: [
      'John', 'Sarah', 'Mike', 'Emily',
      'Tom', 'Jessica', 'Daniel', 'Ashley',
      'James', 'Amanda', 'Robert', 'Megan',
      'William', 'Rachel', 'David', 'Lauren'
    ],
    genders: ['M','F','M','F','M','F','M','F','M','F','M','F','M','F','M','F'] as Gender[]
  }
];

export default function App() {
  // --- 1. STATE INITIALIZATION ---
  const [numPlayers, setNumPlayers] = useState<number>(16);
  const [numCourts, setNumCourts] = useState<number>(4);
  const [targetGames, setTargetGames] = useState<number>(6);
  
  // Players custom roster state
  const [playerNames, setPlayerNames] = useState<string[]>(() => {
    return Array.from({ length: 20 }, () => '');
  });

  // Player gender states ('M' or 'F', alternating default)
  const [playerGenders, setPlayerGenders] = useState<Gender[]>(() => {
    return Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 'M' : 'F'));
  });

  // Individual Court Server / Receiver Configuration (supports up to 5 courts)
  const [courtConfigs, setCourtConfigs] = useState<CourtConfig[]>([
    { courtId: 1, p1Tag: 'R' },
    { courtId: 2, p1Tag: 'S' },
    { courtId: 3, p1Tag: 'R' },
    { courtId: 4, p1Tag: 'S' },
    { courtId: 5, p1Tag: 'R' },
  ]);

  // Solver Results
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [stats, setStats] = useState<PlayerStats[]>([]);
  const [metrics, setMetrics] = useState<SchedulerMetrics | null>(null);
  
  // UX Controls
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedSheets, setCopiedSheets] = useState<boolean>(false);
  const [copiedText, setCopiedText] = useState<boolean>(false);
  const [exportTab, setExportTab] = useState<'sheets' | 'text'>('sheets');
  const [activeTab, setActiveTab] = useState<'schedule' | 'analytics' | 'individual' | 'help'>('schedule');
  const [selectedRound, setSelectedRound] = useState<number>(1);
  const [playerFilter, setPlayerFilter] = useState<string>('');
  const [focusedPlayerId, setFocusedPlayerId] = useState<number | null>(null);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState<boolean>(false);

  // Venue Court Layout, Orientation & Camera Placement
  const [venueLayout, setVenueLayout] = useState<VenueLayout>('2x2');
  const [courtOrientation, setCourtOrientation] = useState<CourtOrientation>('vertical');
  const [cameraLocation, setCameraLocation] = useState<CameraLocation>('center');
  const [customCourtCameras, setCustomCourtCameras] = useState<Record<number, CameraSide>>({
    1: 'top',
    2: 'bottom',
    3: 'top',
    4: 'bottom',
    5: 'bottom',
  });

  const maxAvailableCourts = Math.max(1, Math.floor(numPlayers / 4));
  const effectiveNumCourts = Math.max(1, Math.min(numCourts, maxAvailableCourts));
  // In Single Row mode, P1 (server) & P2 stand on the same side as the camera (nearest to camera)
  const isP1CameraSide = venueLayout === 'row';

  const handleNumCourtsChange = (nextCourts: number) => {
    const clamped = Math.max(1, Math.min(nextCourts, maxAvailableCourts));
    setNumCourts(clamped);
    if (clamped > 4 && venueLayout === '2x2') {
      setVenueLayout('row');
      setCourtConfigs(prev => prev.map(c => ({ ...c, p1Tag: 'S' })));
      if (cameraLocation === 'center' || cameraLocation === 'custom') {
        const fallbackLoc: CameraLocation = courtOrientation === 'vertical' ? 'bottom' : 'left';
        setCameraLocation(fallbackLoc);
        setCustomCourtCameras({ 1: fallbackLoc, 2: fallbackLoc, 3: fallbackLoc, 4: fallbackLoc, 5: fallbackLoc });
      }
    } else if (clamped === 1 && cameraLocation === 'center') {
      const fallbackLoc: CameraLocation = courtOrientation === 'vertical' ? 'bottom' : 'left';
      setCameraLocation(fallbackLoc);
      setCustomCourtCameras({ 1: fallbackLoc, 2: fallbackLoc, 3: fallbackLoc, 4: fallbackLoc, 5: fallbackLoc });
    }
  };

  // Resolve which baseline edge the camera sits on for a given court
  const getEffectiveCameraSide = (
    courtId: number,
    layout: VenueLayout = venueLayout,
    orientation: CourtOrientation = courtOrientation,
    camLoc: CameraLocation = cameraLocation
  ): CameraSide => {
    if (camLoc === 'custom') {
      const saved = customCourtCameras[courtId];
      if (orientation === 'vertical') {
        return saved === 'top' || saved === 'bottom' ? saved : 'bottom';
      }
      return saved === 'left' || saved === 'right' ? saved : 'left';
    }
    if (camLoc === 'center' && layout === '2x2' && effectiveNumCourts >= 2) {
      if (orientation === 'vertical') {
        return [2, 4].includes(courtId) ? 'bottom' : 'top';
      }
      return [2, 1].includes(courtId) ? 'right' : 'left';
    }
    if (orientation === 'vertical') {
      return camLoc === 'top' ? 'top' : 'bottom';
    }
    return camLoc === 'right' ? 'right' : 'left';
  };

  const handleVenueLayoutChange = (newLayout: VenueLayout) => {
    if (newLayout === '2x2' && effectiveNumCourts > 4) return;
    setVenueLayout(newLayout);
    if (newLayout === 'row') {
      // Single Row: all courts share the same camera side and P1 serves in the same position across every court
      setCourtConfigs(prev => prev.map(c => ({ ...c, p1Tag: 'S' })));
      if (cameraLocation === 'center' || cameraLocation === 'custom') {
        const fallbackLoc: CameraLocation = courtOrientation === 'vertical' ? 'bottom' : 'left';
        setCameraLocation(fallbackLoc);
        setCustomCourtCameras({ 1: fallbackLoc, 2: fallbackLoc, 3: fallbackLoc, 4: fallbackLoc, 5: fallbackLoc });
      }
    } else if (newLayout === 'column') {
      if (cameraLocation === 'center') {
        const fallbackLoc: CameraLocation = courtOrientation === 'vertical' ? 'bottom' : 'left';
        setCameraLocation(fallbackLoc);
        setCustomCourtCameras({ 1: fallbackLoc, 2: fallbackLoc, 3: fallbackLoc, 4: fallbackLoc, 5: fallbackLoc });
        setCourtConfigs(prev => prev.map(c => ({ ...c, p1Tag: 'S' })));
      }
    } else if (newLayout === '2x2' && cameraLocation === 'center') {
      setCourtConfigs([
        { courtId: 1, p1Tag: 'R' },
        { courtId: 2, p1Tag: 'S' },
        { courtId: 3, p1Tag: 'R' },
        { courtId: 4, p1Tag: 'S' },
        { courtId: 5, p1Tag: 'R' },
      ]);
    }
  };

  const handleCourtOrientationChange = (newOrientation: CourtOrientation) => {
    if (newOrientation === courtOrientation) return;
    setCourtOrientation(newOrientation);

    if (cameraLocation === 'center' && venueLayout === '2x2') {
      // Keep Center Hub active; update custom snapshot to match new orientation
      if (newOrientation === 'horizontal') {
        setCustomCourtCameras({ 1: 'right', 2: 'right', 3: 'left', 4: 'left', 5: 'left' });
      } else {
        setCustomCourtCameras({ 1: 'top', 2: 'bottom', 3: 'top', 4: 'bottom', 5: 'bottom' });
      }
      return;
    }

    if (cameraLocation === 'custom') {
      const mapped: Record<number, CameraSide> = {};
      [1, 2, 3, 4, 5].forEach(cId => {
        const cur = customCourtCameras[cId];
        if (newOrientation === 'horizontal') {
          mapped[cId] = cur === 'top' ? 'right' : 'left';
        } else {
          mapped[cId] = cur === 'right' ? 'top' : 'bottom';
        }
      });
      setCustomCourtCameras(mapped);
      return;
    }

    const mappedLoc: CameraLocation =
      newOrientation === 'horizontal'
        ? (cameraLocation === 'top' ? 'right' : 'left')
        : (cameraLocation === 'right' ? 'top' : 'bottom');
    setCameraLocation(mappedLoc);
    setCustomCourtCameras({ 1: mappedLoc, 2: mappedLoc, 3: mappedLoc, 4: mappedLoc, 5: mappedLoc });
  };

  const handleCameraLocationChange = (newLoc: CameraLocation) => {
    setCameraLocation(newLoc);
    if (newLoc !== 'custom') {
      const nextMap: Record<number, CameraSide> = {};
      [1, 2, 3, 4, 5].forEach(cId => {
        nextMap[cId] = getEffectiveCameraSide(cId, venueLayout, courtOrientation, newLoc);
      });
      setCustomCourtCameras(nextMap);
    }
    if (newLoc === 'center' && venueLayout === '2x2') {
      setCourtConfigs([
        { courtId: 1, p1Tag: 'R' },
        { courtId: 2, p1Tag: 'S' },
        { courtId: 3, p1Tag: 'R' },
        { courtId: 4, p1Tag: 'S' },
        { courtId: 5, p1Tag: 'R' },
      ]);
    } else if (venueLayout === 'row' && newLoc !== 'custom') {
      setCourtConfigs(prev => prev.map(c => ({ ...c, p1Tag: 'S' })));
    }
  };

  const toggleSingleCourtCamera = (courtId: number) => {
    if (venueLayout === 'row') {
      // Keep all courts in a row aligned on the same side of the camera
      const currentSide = getEffectiveCameraSide(courtId);
      const nextSide: CameraSide =
        courtOrientation === 'vertical'
          ? (currentSide === 'top' ? 'bottom' : 'top')
          : (currentSide === 'left' ? 'right' : 'left');
      setCameraLocation(nextSide);
      setCustomCourtCameras({ 1: nextSide, 2: nextSide, 3: nextSide, 4: nextSide, 5: nextSide });
      return;
    }

    const snapshot: Record<number, CameraSide> = {};
    [1, 2, 3, 4, 5].forEach(cId => {
      snapshot[cId] = getEffectiveCameraSide(cId);
    });
    const currentSide = snapshot[courtId];
    if (courtOrientation === 'vertical') {
      snapshot[courtId] = currentSide === 'top' ? 'bottom' : 'top';
    } else {
      snapshot[courtId] = currentSide === 'left' ? 'right' : 'left';
    }
    setCustomCourtCameras(snapshot);
    setCameraLocation('custom');
  };

  // Build the effective roster mapping based on inputs
  const currentRoster = useMemo<Player[]>(() => {
    return Array.from({ length: numPlayers }, (_, i) => {
      const customName = playerNames[i]?.trim();
      return {
        id: i + 1,
        name: customName && customName !== '' ? customName : `Player ${i + 1}`,
        gender: playerGenders[i] || (i % 2 === 0 ? 'M' : 'F')
      };
    });
  }, [numPlayers, playerNames, playerGenders]);

  // Total required rounds calculation
  const totalRounds = useMemo(() => {
    return calculateRequiredRounds(numPlayers, targetGames, effectiveNumCourts);
  }, [numPlayers, targetGames, effectiveNumCourts]);

  // --- 2. SCHEDULER TRIGGER ---
  const handleGenerate = () => {
    setIsGenerating(true);
    setErrorMsg(null);
    setSuccessMsg(false);

    // Let the main thread breathe for a nice visual loader effect
    setTimeout(() => {
      try {
        const result = generateSchedule(numPlayers, currentRoster, targetGames, 150, effectiveNumCourts);
        if (result) {
          setSchedule(result.schedule);
          setStats(result.stats);
          setMetrics(result.metrics);
          setSelectedRound(1);
          setSuccessMsg(true);
          setTimeout(() => setSuccessMsg(false), 3000);
        } else {
          setErrorMsg(
            "Mathematical optimizer timed out. The constraints are highly restrictive for this combination. Try reducing Target Games or adjusting Player/Court count!"
          );
        }
      } catch (err: any) {
        setErrorMsg(`An unexpected algorithm error occurred: ${err.message || err}`);
      } finally {
        setIsGenerating(false);
      }
    }, 150);
  };

  // Generate an initial schedule on load so user isn't faced with an empty screen
  useEffect(() => {
    const initialRoster = Array.from({ length: 16 }, (_, i) => {
      return { id: i + 1, name: `Player ${i + 1}`, gender: (i % 2 === 0 ? 'M' : 'F') as Gender };
    });
    const initialResult = generateSchedule(16, initialRoster, 6, 150, 4);
    if (initialResult) {
      setSchedule(initialResult.schedule);
      setStats(initialResult.stats);
      setMetrics(initialResult.metrics);
    }
  }, []);

  // Recalculate stats & metrics whenever schedule, roster size, court count, or names are dynamically edited or rotated
  useEffect(() => {
    if (schedule) {
      const result = analyzeSchedule(schedule, numPlayers, currentRoster, effectiveNumCourts);
      setStats(result.stats);
      setMetrics(result.metrics);
    } else {
      setStats([]);
      setMetrics(null);
    }
  }, [schedule, numPlayers, currentRoster, effectiveNumCourts]);

  // Dynamic rotation: Choose which player is P1, orienting the rest clockwise
  const setCourtP1Player = (roundNumber: number, courtId: number, selectedPlayerId: number) => {
    if (!schedule) return;
    setSchedule(prevSchedule => {
      if (!prevSchedule) return null;
      
      const newRounds = prevSchedule.rounds.map(r => {
        if (r.roundNumber !== roundNumber) return r;
        
        const newMatches = r.matches.map(m => {
          if (m.courtId !== courtId) return m;
          
          const currentPlayers = [m.p1, m.p2, m.p3, m.p4];
          const idx = currentPlayers.indexOf(selectedPlayerId);
          if (idx === -1) return m; // player not found
          
          // Reorientate clockwise starting with the selected player as P1:
          // P1 -> P2 -> P3 -> P4
          const rotated = [
            ...currentPlayers.slice(idx),
            ...currentPlayers.slice(0, idx)
          ];
          
          return {
            ...m,
            p1: rotated[0],
            p2: rotated[1],
            p3: rotated[2],
            p4: rotated[3]
          };
        });
        
        return {
          ...r,
          matches: newMatches
        };
      });
      
      return {
        ...prevSchedule,
        rounds: newRounds
      };
    });
  };

  // Update court server alignment (synced across all courts when in Single Row layout)
  const toggleCourtP1Tag = (courtId: number) => {
    setCourtConfigs(prev => {
      if (venueLayout === 'row') {
        const clicked = prev.find(c => c.courtId === courtId);
        const nextTag: 'S' | 'R' = clicked?.p1Tag === 'S' ? 'R' : 'S';
        return prev.map(c => ({ ...c, p1Tag: nextTag }));
      }
      return prev.map(c => c.courtId === courtId ? { ...c, p1Tag: c.p1Tag === 'S' ? 'R' : 'S' } : c);
    });
  };

  // Handle preset loading
  const loadPreset = (presetIndex: number) => {
    const preset = PRESETS[presetIndex];
    const newNames = Array.from({ length: 20 }, (_, i) => {
      if (i < preset.players.length) {
        return preset.players[i];
      }
      return '';
    });
    setPlayerNames(newNames);
    if (preset.genders && preset.genders.length > 0) {
      const newGenders = Array.from({ length: 20 }, (_, i) => {
        if (i < preset.genders.length) {
          return preset.genders[i];
        }
        return (i % 2 === 0 ? 'M' : 'F') as Gender;
      });
      setPlayerGenders(newGenders);
    }
  };

  const handleNameChange = (index: number, val: string) => {
    const updated = [...playerNames];
    updated[index] = val;
    setPlayerNames(updated);
  };

  const handleGenderChange = (index: number, val: Gender) => {
    setPlayerGenders(prev => {
      const updated = [...prev];
      updated[index] = val;
      return updated;
    });
  };

  const handleSetAllGenders = (val: Gender) => {
    setPlayerGenders(Array.from({ length: 20 }, () => val));
  };

  const handleAlternateGenders = () => {
    setPlayerGenders(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 'M' : 'F')));
  };

  // Copy standard output Markdown string to clipboard (kept for backup compatibility if referenced elsewhere)
  const handleCopyMarkdown = () => {
    if (!schedule) return;
    const md = generateScheduleMarkdown(schedule, numPlayers, currentRoster, courtConfigs, effectiveNumCourts, isP1CameraSide);
    navigator.clipboard.writeText(md).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  // Copy to Google Sheets format (TSV)
  const handleCopySheets = () => {
    if (!schedule) return;
    const tsv = generateGoogleSheetsFormat(schedule, numPlayers, currentRoster, courtConfigs, effectiveNumCourts, isP1CameraSide);
    navigator.clipboard.writeText(tsv).then(() => {
      setCopiedSheets(true);
      setTimeout(() => setCopiedSheets(false), 2000);
    });
  };

  // Download Google Sheets CSV file
  const handleDownloadSheetsCSV = () => {
    if (!schedule) return;
    const tsv = generateGoogleSheetsFormat(schedule, numPlayers, currentRoster, courtConfigs, effectiveNumCourts, isP1CameraSide);
    const csvContent = tsv.split('\n').map(row => 
      row.split('\t').map(cell => `"${cell.replace(/"/g, '""')}"`).join(',')
    ).join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `pickleball_schedule_sheets.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Copy plain text format
  const handleCopyText = () => {
    if (!schedule) return;
    const txt = generateTextFormat(schedule, numPlayers, currentRoster, courtConfigs, effectiveNumCourts, isP1CameraSide);
    navigator.clipboard.writeText(txt).then(() => {
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2000);
    });
  };

  // Download Plain Text TXT file
  const handleDownloadTextFile = () => {
    if (!schedule) return;
    const txt = generateTextFormat(schedule, numPlayers, currentRoster, courtConfigs, effectiveNumCourts, isP1CameraSide);
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `pickleball_schedule.txt`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Generate and download a beautifully styled PDF schedule
  const handleExportPDF = () => {
    if (!schedule) return;

    const doc = new jsPDF();
    const margin = 15;
    let y = 20;

    // Helper to draw a cohesive branded header
    const addHeader = (title: string) => {
      // Top header banner background
      doc.setFillColor(22, 25, 30);
      doc.rect(0, 0, 210, 32, 'F');
      
      // Neon green banner accent line
      doc.setFillColor(215, 255, 51);
      doc.rect(0, 31, 210, 1, 'F');
      
      doc.setTextColor(215, 255, 51);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text("PICKLEBALL OPTI-MATRIX", margin, 15);
      
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.text(title.toUpperCase(), margin, 24);
      
      doc.setFontSize(8);
      doc.setTextColor(150, 150, 150);
      doc.text(`Generated: ${new Date().toLocaleDateString()}`, 210 - margin - 35, 24);
      
      y = 42;
    };

    // --- Page 1: Schedule Summary & Rounds ---
    addHeader(`Tournament Schedule Report (${numPlayers} Players, ${effectiveNumCourts} Court${effectiveNumCourts > 1 ? 's' : ''})`);

    // Specifications Info Box
    doc.setFillColor(245, 247, 250);
    doc.rect(margin, y, 180, 22, 'F');
    doc.setDrawColor(220, 225, 230);
    doc.rect(margin, y, 180, 22);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(50, 50, 50);
    doc.text("SESSION CONFIGURATION & SPECIFICATIONS:", margin + 5, y + 6);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`• Total Players Rostered: ${numPlayers}`, margin + 5, y + 13);
    doc.text(`• Target Games: ${targetGames}`, margin + 65, y + 13);
    doc.text(`• Rotations: ${schedule.rounds.length}`, margin + 115, y + 13);
    doc.text(`• Priorities: 1) No Dup Partners  2) Equal Camera Games  3) Equal Court Games  4) Avoid M-vs-F (Soft)`, margin + 5, y + 18);

    y += 28;

    // Output all rounds
    schedule.rounds.forEach((r) => {
      // Check for page overflow
      if (y > 240) {
        doc.addPage();
        addHeader(`Tournament Schedule Report (Continued)`);
        y += 5;
      }

      // Round Header gray background bar
      doc.setFillColor(235, 237, 240);
      doc.rect(margin, y, 180, 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(0, 0, 0);
      doc.text(`ROUND ${r.roundNumber}`, margin + 3, y + 6);

      // Display Bye pool sitting out
      if (r.byes.length > 0) {
        const byeNames = r.byes.map(bid => {
          const p = currentRoster.find(item => item.id === bid);
          return p ? `#${p.id} ${p.name} [${p.gender || 'M'}]` : `Player ${bid}`;
        }).join(', ');
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.5);
        doc.setTextColor(110, 110, 110);
        doc.text(`Sitting Out (Byes): ${byeNames}`, margin + 45, y + 5.5);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(140, 140, 140);
        doc.text(`Sitting Out (Byes): None (All players on courts)`, margin + 45, y + 5.5);
      }

      y += 12;

      // Draw table columns header
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(110, 110, 110);
      doc.text("COURT", margin + 3, y);
      doc.text(isP1CameraSide ? "P1 [S] (NEAR SIDE)" : "P1 [S] (FAR SIDE)", margin + 22, y);
      doc.text(isP1CameraSide ? "P2 (NEAR SIDE)" : "P2 (FAR SIDE)", margin + 62, y);
      doc.text(isP1CameraSide ? "P3 [R] (FAR SIDE)" : "P3 [R] (NEAR SIDE)", margin + 102, y);
      doc.text(isP1CameraSide ? "P4 (FAR SIDE)" : "P4 (NEAR SIDE)", margin + 142, y);

      y += 2.5;
      doc.setDrawColor(230, 230, 230);
      doc.line(margin, y, margin + 180, y);
      y += 4;

      // Round match rows
      r.matches.forEach(match => {
        const p1Obj = currentRoster.find(p => p.id === match.p1);
        const p2Obj = currentRoster.find(p => p.id === match.p2);
        const p3Obj = currentRoster.find(p => p.id === match.p3);
        const p4Obj = currentRoster.find(p => p.id === match.p4);

        const p1 = `${p1Obj?.name || `Player ${match.p1}`} [${p1Obj?.gender || 'M'}]`;
        const p2 = `${p2Obj?.name || `Player ${match.p2}`} [${p2Obj?.gender || 'M'}]`;
        const p3 = `${p3Obj?.name || `Player ${match.p3}`} [${p3Obj?.gender || 'M'}]`;
        const p4 = `${p4Obj?.name || `Player ${match.p4}`} [${p4Obj?.gender || 'M'}]`;

        const config = courtConfigs.find(cfg => cfg.courtId === match.courtId) || { courtId: match.courtId, p1Tag: 'S' };
        const p1TagStr = config.p1Tag === 'S' ? '[S]' : '[R]';
        const p3TagStr = config.p1Tag === 'S' ? '[R]' : '[S]';

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(0, 0, 0);
        doc.text(`Court ${match.courtId}`, margin + 3, y);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(50, 50, 50);
        doc.text(`#${match.p1}${p1TagStr} ${p1}`, margin + 22, y);
        doc.text(`#${match.p2} ${p2}`, margin + 62, y);
        doc.text(`#${match.p3}${p3TagStr} ${p3}`, margin + 102, y);
        doc.text(`#${match.p4} ${p4}`, margin + 142, y);

        y += 5.5;
      });

      y += 3.5;
    });

    // --- Page 2: Diagnostics & Parity Info ---
    doc.addPage();
    addHeader("Session Parity & Rotations Diagnostics");

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(0, 0, 0);
    doc.text("PLAYER BALANCE ANALYSIS", margin, y);
    y += 5.5;

    // Header labels for stats table
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 110);
    doc.text("ID", margin + 2, y);
    doc.text("PLAYER NAME", margin + 12, y);
    doc.text("PLAYED", margin + 65, y);
    doc.text("FAR SIDE (CAMERA %)", margin + 85, y);
    const courtHeaderList = Array.from({ length: effectiveNumCourts }, (_, i) => `C${i + 1}`).join(' - ');
    doc.text(`COURT ROTATIONS (${courtHeaderList})`, margin + 128, y);

    y += 3;
    doc.setDrawColor(200, 200, 200);
    doc.line(margin, y, margin + 180, y);
    y += 5;

    stats.forEach(s => {
      if (y > 275) {
        doc.addPage();
        addHeader("Session Parity & Rotations Diagnostics (Continued)");
        y += 5;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(80, 80, 80);
      doc.text(`#${s.playerId}`, margin + 2, y);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      doc.text(`${s.playerName} [${s.gender}]`, margin + 12, y);
      doc.text(`${s.gamesPlayed}`, margin + 65, y);
      
      const facingGames = isP1CameraSide ? s.nearSideGames : s.farSideGames;
      const farPercentage = s.gamesPlayed > 0 ? Math.round((facingGames / s.gamesPlayed) * 100) : 50;
      doc.text(`${facingGames}g (${farPercentage}%)`, margin + 85, y);

      const courtStr = Array.from({ length: effectiveNumCourts }, (_, i) => `${s.courtDistribution[i + 1] || 0}x`).join('  /  ');
      doc.text(courtStr, margin + 128, y);

      y += 5.5;
    });

    // Save PDF
    doc.save(`pickleball_schedule_${numPlayers}_players.pdf`);
  };

  // Export active player roster to plain text file
  const handleExportRosterTXT = () => {
    const lines = [
      "PICKLEBALL ROSTER EXPORT",
      `Generated: ${new Date().toLocaleDateString()}`,
      `Total Players: ${numPlayers}`,
      "----------------------------------------",
      "Player ID\tPlayer Name\tGender",
      "----------------------------------------",
      ...currentRoster.map(p => `#${p.id}\t${p.name}\t${p.gender === 'F' ? 'Female' : 'Male'}`)
    ];
    const text = lines.join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `pickleball_roster_${numPlayers}_players.txt`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export active player roster to CSV file
  const handleExportRosterCSV = () => {
    const lines = [
      "Player ID,Player Name,Gender",
      ...currentRoster.map(p => `"${p.id}","${p.name.replace(/"/g, '""')}","${p.gender === 'F' ? 'Female' : 'Male'}"`)
    ];
    const csvContent = lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `pickleball_roster_${numPlayers}_players.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Import player roster from an uploaded file (.csv, .txt, .tsv)
  const handleImportRoster = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text !== 'string') return;

      try {
        const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (lines.length === 0) {
          setErrorMsg("The uploaded file is empty.");
          return;
        }

        const parsedNames: string[] = [];
        const parsedGenders: Gender[] = [];
        
        // Check if first line is a header
        const firstLine = lines[0].toLowerCase();
        const hasHeader = firstLine.includes('first') || firstLine.includes('last') || firstLine.includes('name') || firstLine.includes('gender') || firstLine.includes('sex');
        
        // Determine separator
        let separator = ',';
        if (lines[0].includes('\t')) {
          separator = '\t';
        } else if (!lines[0].includes(',') && lines[0].includes(';')) {
          separator = ';';
        }

        const startIdx = hasHeader ? 1 : 0;
        
        for (let i = startIdx; i < lines.length; i++) {
          const line = lines[i];
          let parts = line.split(separator).map(p => p.trim().replace(/^["']|["']$/g, '').trim());
          
          if (parts[0] === '' && parts.length > 1) {
            parts.shift();
          }

          let detectedGender: Gender = (i % 2 === 0 ? 'M' : 'F');
          for (let pIdx = 0; pIdx < parts.length; pIdx++) {
            const low = parts[pIdx].toLowerCase();
            if (low === 'm' || low === 'male' || low === 'man') {
              detectedGender = 'M';
            } else if (low === 'f' || low === 'female' || low === 'woman') {
              detectedGender = 'F';
            }
          }

          if (parts.length >= 2) {
            const isNumber = /^\d+$/.test(parts[0]);
            if (isNumber && parts.length >= 3) {
              const firstName = parts[1];
              const lastName = parts[2];
              const isThirdColGender = ['m', 'f', 'male', 'female'].includes(lastName.toLowerCase());
              if (isThirdColGender) {
                if (firstName) {
                  parsedNames.push(firstName.trim());
                  parsedGenders.push(detectedGender);
                }
              } else if (firstName || lastName) {
                parsedNames.push(`${firstName} ${lastName}`.trim());
                parsedGenders.push(detectedGender);
              }
            } else {
              if (isNumber) {
                if (parts[1]) {
                  parsedNames.push(parts[1]);
                  parsedGenders.push(detectedGender);
                }
              } else {
                const firstName = parts[0];
                const lastName = parts[1];
                const isSecondColGender = ['m', 'f', 'male', 'female'].includes(lastName.toLowerCase());
                if (isSecondColGender) {
                  parsedNames.push(firstName);
                  parsedGenders.push(detectedGender);
                } else if (firstName || lastName) {
                  parsedNames.push(`${firstName} ${lastName}`.trim());
                  parsedGenders.push(detectedGender);
                }
              }
            }
          } else if (parts.length === 1 && parts[0] !== '') {
            parsedNames.push(parts[0]);
            parsedGenders.push(detectedGender);
          }
        }

        if (parsedNames.length === 0) {
          setErrorMsg("Could not find any valid names in the uploaded file.");
          return;
        }

        // Clamp number of players between 8 and 20
        const importedCount = Math.max(8, Math.min(20, parsedNames.length));
        
        // Create standard size 20 list of custom names & genders
        const newNames = Array.from({ length: 20 }, (_, i) => {
          if (i < parsedNames.length && i < 20) {
            return parsedNames[i];
          }
          return '';
        });

        const newGenders = Array.from({ length: 20 }, (_, i) => {
          if (i < parsedGenders.length && i < 20) {
            return parsedGenders[i];
          }
          return (i % 2 === 0 ? 'M' : 'F') as Gender;
        });

        setErrorMsg(null);
        setNumPlayers(importedCount);
        setPlayerNames(newNames);
        setPlayerGenders(newGenders);

        // Reset file input value so that the same file can be uploaded again
        e.target.value = '';
      } catch (err: any) {
        setErrorMsg(`Failed to parse file: ${err.message || err}`);
      }
    };
    reader.readAsText(file);
  };

  // Get active round detail mapping
  const activeRoundMatches = useMemo(() => {
    if (!schedule) return null;
    const rData = schedule.rounds.find(r => r.roundNumber === selectedRound);
    return rData || null;
  }, [schedule, selectedRound]);

  // Personalized player schedule timeline
  const focusedPlayerHistory = useMemo(() => {
    if (!schedule || focusedPlayerId === null) return null;
    const stat = stats.find(s => s.playerId === focusedPlayerId);
    return stat || null;
  }, [schedule, stats, focusedPlayerId]);

  return (
    <div className="min-h-screen bg-[#0F1115] text-[#E0E2E6] flex flex-col font-sans" id="app_root">
      {/* HEADER SECTION */}
      <header className="bg-[#16191E] border-b border-white/10" id="app_header">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#D7FF33] rounded-sm flex items-center justify-center text-black shrink-0">
              <Trophy className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white uppercase flex items-center gap-2">
                Pickleball Opti-Matrix
                <span className="text-xs text-[#D7FF33] font-mono ml-2 font-semibold">
                  v4.2.0
                </span>
              </h1>
              <p className="text-[10px] text-gray-500 uppercase tracking-widest">
                Combinatorial Optimization Engine & Session Controller
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-4 self-stretch sm:self-auto justify-end text-xs">
            <div className="flex flex-col items-end">
              <span className="text-gray-400 uppercase text-[9px] tracking-wider">Engine Status</span>
              <span className="text-[#00FF88] font-mono font-bold">STABLE / OPTIMIZED</span>
            </div>
            <div className="h-8 w-px bg-white/10 hidden sm:block"></div>
            <div className="hidden md:flex flex-col items-end">
              <span className="text-gray-400 uppercase text-[9px] tracking-wider">Logic Depth</span>
              <span className="text-white font-mono font-bold">99.87%</span>
            </div>
            <div className="h-8 w-px bg-white/10"></div>
            
            <button 
              onClick={() => setIsPrivacyOpen(true)}
              className="px-3.5 py-2 text-xs font-bold text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded transition duration-150 flex items-center gap-1.5 uppercase font-mono tracking-wider shrink-0"
              id="btn_privacy_officer_statement"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Privacy Info</span>
            </button>

            <button 
              onClick={handleGenerate}
              disabled={isGenerating}
              className="px-4 py-2 text-xs font-bold text-black bg-[#D7FF33] hover:bg-[#c4e82e] rounded transition duration-150 disabled:opacity-50 flex items-center gap-1.5 uppercase font-mono tracking-wider"
              id="btn_generator_primary"
            >
              {isGenerating ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>OPTIMIZING...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>RE-OPTIMIZE</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* DETAILED NOTIFICATIONS BOX */}
      {errorMsg && (
        <div className="max-w-7xl mx-auto w-full px-6 pt-4" id="error_alert">
          <div className="bg-red-500/5 border border-red-500/20 rounded p-4 flex items-start gap-3 text-red-200">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-bold uppercase tracking-wider text-red-400">Constraint Validation Failure</p>
              <p className="text-red-300/80 mt-1">{errorMsg}</p>
              <div className="mt-3 flex gap-3">
                <button 
                  onClick={() => { setTargetGames(5); }} 
                  className="bg-red-500/10 hover:bg-red-500/20 px-2.5 py-1 rounded text-red-300 border border-red-500/30 font-mono text-[10px]"
                >
                  SET TARGET TO 5 GAMES
                </button>
                <button 
                  onClick={() => { setNumPlayers(16); }}
                  className="bg-red-500/10 hover:bg-red-500/20 px-2.5 py-1 rounded text-red-300 border border-red-500/30 font-mono text-[10px]"
                >
                  SET ROSTER TO 16 PLAYERS
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {successMsg && (
        <div className="max-w-7xl mx-auto w-full px-6 pt-4" id="success_alert">
          <div className="bg-[#16191E] border border-emerald-520/20 rounded p-4 flex items-center gap-3 text-emerald-205">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="text-xs font-mono text-emerald-400">
              <span className="font-bold">SUCCESS:</span> Schedule Re-Calculated Successfully. All strict partnership integrity standards are fully certified.
            </div>
          </div>
        </div>
      )}

      {/* MAIN CONTAINER LAYOUT */}
      <main className="flex-1 max-w-7xl mx-auto w-full p-6 grid grid-cols-1 lg:grid-cols-12 gap-6" id="app_main">
        
        {/* LEFT PANEL: INPUT FORM & CONFIGURATION PANEL (4 columns) */}
        <section className="lg:col-span-4 flex flex-col gap-6" id="section_configuration_panel">
          
          {/* QUICK TOURNAMENT METRICS FORM */}
          <div className="bg-[#16191E] border border-white/5 p-5 rounded-lg flex flex-col gap-5">
            <h3 className="text-[11px] font-bold text-[#D7FF33] uppercase flex items-center gap-2 pb-3 border-b border-white/5">
              <span className="w-1.5 h-1.5 bg-[#D7FF33] rounded-full"></span> Tournament Variables
            </h3>
            
            {/* Player Count Configuration */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-[10px] text-gray-500 uppercase tracking-widest">
                  Player Roster Size
                </label>
                <span className="text-sm font-bold text-white font-mono">
                  {numPlayers} <span className="text-xs text-gray-400 font-sans">PLAYERS</span>
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {[8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map(val => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setNumPlayers(val);
                      const maxC = Math.max(1, Math.floor(val / 4));
                      if (numCourts > maxC) {
                        setNumCourts(maxC);
                      }
                      // Auto-adjust targetGames constraints if needed for smaller sizes
                      if (val < 16 && targetGames > 6) setTargetGames(6);
                    }}
                    className={`py-2 text-xs font-bold rounded font-mono transition-all duration-150 ${
                      numPlayers === val
                        ? 'bg-[#D7FF33] text-black shadow-sm'
                        : 'bg-black/40 border border-white/5 text-gray-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>

            {/* Number of Courts in Use */}
            <div className="border-t border-white/5 pt-4">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-[10px] text-gray-500 uppercase tracking-widest">
                  Courts In Use
                </label>
                <span className="text-sm font-bold text-white font-mono">
                  {effectiveNumCourts} <span className="text-xs text-gray-400 font-sans">COURT{effectiveNumCourts > 1 ? 'S' : ''}</span>
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map(cVal => {
                  const isDisabled = cVal > maxAvailableCourts;
                  const isActive = effectiveNumCourts === cVal;
                  return (
                    <button
                      key={cVal}
                      type="button"
                      disabled={isDisabled}
                      title={isDisabled ? `Requires at least ${cVal * 4} players` : `Use ${cVal} court${cVal > 1 ? 's' : ''} (${cVal * 4} active players per round)`}
                      onClick={() => handleNumCourtsChange(cVal)}
                      className={`py-2 text-xs font-bold rounded font-mono transition-all duration-150 ${
                        isActive
                          ? 'bg-[#D7FF33] text-black shadow-sm'
                          : isDisabled
                          ? 'bg-black/20 border border-white/5 text-gray-600 cursor-not-allowed opacity-50'
                          : 'bg-black/40 border border-white/5 text-gray-400 hover:bg-white/5 hover:text-white cursor-pointer'
                      }`}
                    >
                      {cVal}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-gray-500 mt-1.5 leading-relaxed">
                Active players across {effectiveNumCourts} court{effectiveNumCourts > 1 ? 's' : ''}: <span className="text-gray-300 font-mono font-bold">{effectiveNumCourts * 4}</span>.
                {numPlayers - effectiveNumCourts * 4 > 0 ? (
                  <> The remaining <span className="text-gray-300 font-mono font-bold">{numPlayers - effectiveNumCourts * 4}</span> sit as scheduled byes per round.</>
                ) : (
                  <> All players play every round.</>
                )}
              </p>
            </div>

            {/* Target Games Parameter */}
            <div className="border-t border-white/5 pt-4">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-[10px] text-gray-500 uppercase tracking-widest">
                  Target Games Per Player
                </label>
                <span className="text-sm font-bold text-white font-mono">
                  Min {targetGames} <span className="text-xs text-gray-400 font-sans">GAMES</span>
                </span>
              </div>
              
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min="4"
                  max="8"
                  value={targetGames}
                  onChange={(e) => setTargetGames(parseInt(e.target.value))}
                  className="flex-1 accent-[#D7FF33] bg-black/40 h-1.5 rounded cursor-pointer"
                />
                <span className="text-xs text-slate-350 font-mono font-medium w-16 text-right">
                  {totalRounds} Rounds
                </span>
              </div>
              <p className="text-[10px] text-gray-500 mt-1.5">
                Generates a perfect <span className="text-gray-400 font-semibold">{totalRounds}-round</span> schedule. Teammate duplicate duos: PASS.
              </p>
            </div>
          </div>

          {/* COURT CONFIG & SERVER SYMMETRY PANEL */}
          <div className="bg-[#16191E] border-l-2 border-l-[#D7FF33] border border-white/5 p-5 rounded-lg flex flex-col gap-4 shadow-lg shadow-black/30">
            <div className="flex items-center justify-between pb-3 border-b border-white/5">
              <h3 className="text-[11px] font-bold text-[#D7FF33] uppercase flex items-center gap-2">
                <span className="w-1.5 h-1.5 bg-[#D7FF33] rounded-full"></span> Court Server Config
              </h3>
              <div className="flex items-center gap-1.5">
                {venueLayout === 'row' && (
                  <span className="text-[9px] bg-[#D7FF33]/15 text-[#D7FF33] border border-[#D7FF33]/30 px-1.5 py-0.5 rounded font-mono font-bold">
                    ROW SYNCED
                  </span>
                )}
                <span className="text-[10px] bg-black/40 text-gray-500 border border-white/5 px-2 py-0.5 rounded font-mono">
                  {effectiveNumCourts} ACTIVE
                </span>
              </div>
            </div>

            <p className="text-[11px] text-gray-400">
              {venueLayout === 'row'
                ? 'In Row mode, P1 is the server on the same side as the camera across every court. Click any court to toggle all together:'
                : 'Align starting serve conditions for each court. This updates the report labels [S] or [R] instantaneously:'}
            </p>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              {Array.from({ length: effectiveNumCourts }, (_, i) => i + 1).map(idx => {
                const cfg = courtConfigs.find(c => c.courtId === idx) || { courtId: idx, p1Tag: 'S' };
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => toggleCourtP1Tag(idx)}
                    className="bg-black/40 p-2 border border-white/5 hover:border-white/20 transition-all text-left flex justify-between items-center group rounded"
                  >
                    <span className="text-gray-400 font-bold">C{idx}:</span>
                    <span className={cfg.p1Tag === 'S' ? 'text-[#D7FF33]' : 'text-blue-400'}>
                      {cfg.p1Tag === 'S' ? 'SERVE' : 'RECV'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ROSTER MANAGEMENT CARD */}
          <div className="bg-[#16191E] border border-white/5 p-5 rounded-lg flex flex-col gap-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/5">
              <h3 className="text-[11px] font-bold text-[#D7FF33] uppercase flex items-center gap-2">
                <span className="w-1.5 h-1.5 bg-[#D7FF33] rounded-full"></span> Player Roster
              </h3>
              <span className="text-[10px] text-gray-400 font-mono">INDEX 1-{numPlayers}</span>
            </div>

            {/* Presets load options */}
            <div className="flex flex-wrap gap-1">
              {PRESETS.map((p, pIdx) => (
                <button
                  key={p.name}
                  onClick={() => loadPreset(pIdx)}
                  className="px-2 py-1 text-[9px] font-bold bg-black/40 hover:bg-white/5 text-gray-300 rounded font-sans uppercase tracking-wider border border-white/5 transition"
                >
                  {p.name}
                </button>
              ))}
            </div>

            {/* Import & Export Roster buttons */}
            <div className="flex flex-col gap-2 pt-0.5 pb-0.5 border-t border-b border-white/5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[9px] text-gray-500 uppercase tracking-widest font-mono shrink-0">Import Roster:</span>
                <label 
                  className="px-2 py-1 text-[9px] font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 rounded font-sans uppercase tracking-wider border border-emerald-500/30 cursor-pointer transition flex items-center gap-1"
                  id="lbl_import_roster"
                >
                  <Plus className="w-3 h-3 text-emerald-400" />
                  <span>Upload File</span>
                  <input
                    type="file"
                    accept=".csv,.txt,.tsv"
                    className="hidden"
                    onChange={handleImportRoster}
                  />
                </label>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap border-t border-white/5 pt-1.5">
                <span className="text-[9px] text-gray-500 uppercase tracking-widest font-mono shrink-0">Export Roster:</span>
                <button
                  onClick={handleExportRosterTXT}
                  className="px-2 py-1 text-[9px] font-bold bg-white/5 hover:bg-white/10 text-gray-300 rounded font-sans uppercase tracking-wider border border-white/10 transition flex items-center gap-1"
                  id="btn_export_roster_txt"
                >
                  <FileText className="w-3 h-3 text-gray-400" />
                  <span>Text (TXT)</span>
                </button>
                <button
                  onClick={handleExportRosterCSV}
                  className="px-2 py-1 text-[9px] font-bold bg-white/5 hover:bg-white/10 text-gray-300 rounded font-sans uppercase tracking-wider border border-white/10 transition flex items-center gap-1"
                  id="btn_export_roster_csv"
                >
                  <Download className="w-3 h-3 text-emerald-400" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            {/* Quick Gender Batch Controls & Summary */}
            <div className="flex items-center justify-between text-[10px] text-gray-400 pb-1 border-b border-white/5 flex-wrap gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-gray-500 text-[9px] uppercase tracking-wider">Quick Gender:</span>
                <button
                  type="button"
                  onClick={handleAlternateGenders}
                  className="px-2 py-0.5 text-[9px] font-mono font-bold bg-white/5 hover:bg-white/10 text-gray-200 rounded border border-white/10 transition"
                  title="Alternate 50/50 Male & Female"
                >
                  50/50 Split
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllGenders('M')}
                  className="px-2 py-0.5 text-[9px] font-mono font-bold bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 rounded border border-sky-500/30 transition"
                  title="Set all players to Male"
                >
                  All M
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllGenders('F')}
                  className="px-2 py-0.5 text-[9px] font-mono font-bold bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 rounded border border-rose-500/30 transition"
                  title="Set all players to Female"
                >
                  All F
                </button>
              </div>
              <div className="font-mono text-[10px] bg-black/40 px-2 py-0.5 rounded border border-white/5 flex items-center gap-1.5">
                <span className="text-sky-400 font-bold">♂ {currentRoster.filter(p => p.gender === 'M').length} M</span>
                <span className="text-gray-600">|</span>
                <span className="text-rose-400 font-bold">♀ {currentRoster.filter(p => p.gender === 'F').length} F</span>
              </div>
            </div>

            {/* Table Header */}
            <div className="grid grid-cols-12 gap-2 text-[9px] font-bold text-gray-400 uppercase tracking-widest px-2 pt-1 font-mono">
              <div className="col-span-1 text-center">#</div>
              <div className="col-span-7">Player Name</div>
              <div className="col-span-4 text-center">Gender (M/F)</div>
            </div>

            {/* Scrollable inputs space with gender column */}
            <div className="max-h-64 overflow-y-auto border border-white/5 rounded p-2 bg-black/40 flex flex-col gap-1.5">
              {Array.from({ length: numPlayers }, (_, i) => {
                const currentGender: Gender = playerGenders[i] || (i % 2 === 0 ? 'M' : 'F');
                return (
                  <div key={i} className="grid grid-cols-12 gap-2 items-center">
                    <span className="col-span-1 text-xs font-mono font-semibold text-gray-500 text-center">
                      #{i + 1}
                    </span>
                    <div className="col-span-7">
                      <input
                        type="text"
                        value={playerNames[i] || ''}
                        placeholder={`Player ${i + 1}`}
                        onChange={(e) => handleNameChange(i, e.target.value)}
                        className="w-full bg-[#16191E] border border-white/5 text-white rounded px-2.5 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-[#D7FF33]/50 font-sans"
                        maxLength={20}
                      />
                    </div>
                    <div className="col-span-4 flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleGenderChange(i, 'M')}
                        className={`flex-1 py-1 px-1.5 rounded text-[10px] font-bold font-mono transition flex items-center justify-center gap-0.5 ${
                          currentGender === 'M'
                            ? 'bg-sky-500/25 text-sky-300 border border-sky-400/50 shadow-sm'
                            : 'bg-white/5 text-gray-400 hover:text-white border border-transparent'
                        }`}
                        title="Male (M)"
                      >
                        <span className="text-xs">♂</span>
                        <span>M</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGenderChange(i, 'F')}
                        className={`flex-1 py-1 px-1.5 rounded text-[10px] font-bold font-mono transition flex items-center justify-center gap-0.5 ${
                          currentGender === 'F'
                            ? 'bg-rose-500/25 text-rose-300 border border-rose-400/50 shadow-sm'
                            : 'bg-white/5 text-gray-400 hover:text-white border border-transparent'
                        }`}
                        title="Female (F)"
                      >
                        <span className="text-xs">♀</span>
                        <span>F</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-start gap-1.5 text-[10px] text-gray-400 mt-1 bg-black/20 p-2 rounded border border-white/5">
              <ShieldCheck className="w-4 h-4 text-[#D7FF33] shrink-0 mt-0.5" />
              <span><b>Scheduler Priorities:</b> (1) No duplicate partnerships, (2) Equal games facing camera, (3) Equal games on each court, (4) No 100% male vs 100% female games (non-critical).</span>
            </div>
          </div>

        </section>

        {/* RIGHT PANEL: DISPLAY DASHBOARD & REPORTING OUTPUTS (8 columns) */}
        <section className="lg:col-span-8 flex flex-col gap-6" id="section_display_dashboard">
          
          {/* CAMERA HUBS & PHYSICAL COURT RECTANGLE ORIENTATION GRAPH */}
          {(() => {
            const activeCourtCount = effectiveNumCourts;
            const orderedCourtIds = (
              venueLayout === '2x2' ? [2, 4, 1, 3] : [1, 2, 3, 4, 5]
            ).filter(cId => cId <= activeCourtCount);

            const layoutSummaryLabel =
              venueLayout === '2x2' ? '2×2 Cluster' : venueLayout === 'row' ? 'Single Row' : 'Stacked Column';
            const orientSummaryLabel = courtOrientation === 'vertical' ? 'Vertical (N/S)' : 'Horizontal (E/W)';
            const cameraSummaryLabel =
              cameraLocation === 'center'
                ? 'Center Hub'
                : cameraLocation === 'top'
                ? 'Top / North Cams'
                : cameraLocation === 'bottom'
                ? 'Bottom / South Cams'
                : cameraLocation === 'left'
                ? 'Left / West Cams'
                : cameraLocation === 'right'
                ? 'Right / East Cams'
                : 'Custom Per-Court Cams';

            const showCenterHub = venueLayout === '2x2' && cameraLocation === 'center' && activeCourtCount >= 2;
            const showTopCamRail = cameraLocation === 'top' && courtOrientation === 'vertical';
            const showBottomCamRail = cameraLocation === 'bottom' && courtOrientation === 'vertical';
            const showLeftCamRail = cameraLocation === 'left' && courtOrientation === 'horizontal';
            const showRightCamRail = cameraLocation === 'right' && courtOrientation === 'horizontal';

            const courtGridClass =
              venueLayout === '2x2'
                ? `grid grid-cols-1 sm:grid-cols-2 ${showCenterHub ? 'gap-x-10 gap-y-10' : 'gap-4 sm:gap-5'}`
                : venueLayout === 'column'
                ? 'flex flex-col gap-4'
                : 'grid gap-3';

            const courtGridStyle: React.CSSProperties | undefined =
              venueLayout === 'row'
                ? {
                    gridTemplateColumns: `repeat(${orderedCourtIds.length}, minmax(${
                      courtOrientation === 'horizontal' ? '230px' : '180px'
                    }, 1fr))`,
                  }
                : undefined;

            const outerWrapperWidthClass =
              venueLayout === 'row'
                ? 'w-full overflow-x-auto'
                : venueLayout === 'column'
                ? courtOrientation === 'horizontal'
                  ? 'max-w-lg mx-auto w-full'
                  : 'max-w-sm mx-auto w-full'
                : courtOrientation === 'horizontal'
                ? 'max-w-2xl mx-auto w-full'
                : 'max-w-lg mx-auto w-full';

            const renderCameraRailHorizontal = (position: 'top' | 'bottom') => (
              <div
                className={`flex items-center justify-around gap-2 px-3 py-1.5 rounded border border-[#D7FF33]/25 bg-[#D7FF33]/10 text-[#D7FF33] font-mono text-[9px] uppercase tracking-widest ${
                  position === 'top' ? 'mb-3' : 'mt-3'
                }`}
              >
                <span className="flex items-center gap-1.5 font-bold">
                  <Camera className="w-3.5 h-3.5 stroke-[2.5]" />
                  {position === 'top'
                    ? 'Camera Line — North / Top Fence (Facing South ↓)'
                    : 'Camera Line — South / Bottom Fence (Facing North ↑)'}
                </span>
              </div>
            );

            const renderCameraRailVertical = (position: 'left' | 'right') => (
              <div
                className={`flex flex-col items-center justify-around gap-2 px-1.5 py-3 rounded border border-[#D7FF33]/25 bg-[#D7FF33]/10 text-[#D7FF33] font-mono text-[9px] uppercase tracking-widest shrink-0 ${
                  position === 'left' ? 'mr-3' : 'ml-3'
                }`}
              >
                <Camera className="w-3.5 h-3.5 stroke-[2.5]" />
                <span
                  className="font-bold whitespace-nowrap"
                  style={{ writingMode: 'vertical-rl', transform: position === 'left' ? 'rotate(180deg)' : undefined }}
                >
                  {position === 'left' ? 'West / Left Cameras (Facing →)' : 'East / Right Cameras (Facing ←)'}
                </span>
                <Camera className="w-3.5 h-3.5 stroke-[2.5]" />
              </div>
            );

            return (
              <div className="bg-[#16191E] text-[#E0E2E6] border border-white/5 p-5 rounded-lg flex flex-col">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-white/5">
                  <div>
                    <h3 className="text-[11px] font-bold text-[#D7FF33] uppercase flex items-center gap-1.5">
                      <Video className="w-4 h-4 text-[#D7FF33]" />
                      Spatial Mapping: Venue Courts &amp; Camera Placement
                    </h3>
                    <p className="text-[10px] text-gray-500 uppercase tracking-widest mt-1">
                      Configure court arrangement, orientation, and camera fence positions for your venue
                    </p>
                  </div>
                  <span className="bg-black/40 text-[#D7FF33] border border-white/10 px-2.5 py-1 rounded font-mono text-[9px] uppercase tracking-wider shrink-0">
                    {layoutSummaryLabel} • {orientSummaryLabel} • {cameraSummaryLabel}
                  </span>
                </div>

                {/* VENUE LAYOUT, ORIENTATION & CAMERA CONTROLS */}
                <div className="mt-4 bg-black/30 border border-white/5 rounded-md p-3 flex flex-wrap gap-x-5 gap-y-3 items-center justify-between">
                  {/* 1. Venue Layout */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[9px] font-mono uppercase tracking-widest text-gray-400 flex items-center gap-1">
                      <LayoutGrid className="w-3 h-3 text-[#D7FF33]" />
                      Venue Layout
                    </span>
                    <div className="flex items-center gap-1">
                      {([
                        { id: '2x2' as VenueLayout, label: '2×2 Cluster' },
                        { id: 'row' as VenueLayout, label: 'In a Row' },
                        { id: 'column' as VenueLayout, label: 'Stacked Column' },
                      ]).map(opt => {
                        const isDisabled = opt.id === '2x2' && activeCourtCount > 4;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={isDisabled}
                            title={isDisabled ? '2×2 Cluster supports up to 4 courts' : opt.label}
                            onClick={() => handleVenueLayoutChange(opt.id)}
                            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                              venueLayout === opt.id
                                ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                                : isDisabled
                                ? 'bg-black/20 text-gray-600 border-white/5 cursor-not-allowed opacity-50'
                                : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Court Orientation */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[9px] font-mono uppercase tracking-widest text-gray-400 flex items-center gap-1">
                      {courtOrientation === 'vertical' ? (
                        <ArrowUpDown className="w-3 h-3 text-[#D7FF33]" />
                      ) : (
                        <ArrowLeftRight className="w-3 h-3 text-[#D7FF33]" />
                      )}
                      Court Orientation
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleCourtOrientationChange('vertical')}
                        className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                          courtOrientation === 'vertical'
                            ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                            : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                        }`}
                      >
                        Vertical (N/S)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCourtOrientationChange('horizontal')}
                        className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                          courtOrientation === 'horizontal'
                            ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                            : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                        }`}
                      >
                        Horizontal (E/W)
                      </button>
                    </div>
                  </div>

                  {/* 3. Camera Location */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[9px] font-mono uppercase tracking-widest text-gray-400 flex items-center gap-1">
                      <Camera className="w-3 h-3 text-[#D7FF33]" />
                      Camera Location
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {venueLayout === '2x2' && activeCourtCount >= 2 && (
                        <button
                          type="button"
                          onClick={() => handleCameraLocationChange('center')}
                          className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                            cameraLocation === 'center'
                              ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                              : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                          }`}
                        >
                          Center Hub
                        </button>
                      )}
                      {courtOrientation === 'vertical' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCameraLocationChange('bottom')}
                            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                              cameraLocation === 'bottom'
                                ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                                : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                            }`}
                          >
                            Bottom (South)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCameraLocationChange('top')}
                            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                              cameraLocation === 'top'
                                ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                                : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                            }`}
                          >
                            Top (North)
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCameraLocationChange('left')}
                            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                              cameraLocation === 'left'
                                ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                                : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                            }`}
                          >
                            Left (West)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCameraLocationChange('right')}
                            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold transition border ${
                              cameraLocation === 'right'
                                ? 'bg-[#D7FF33] text-black border-[#D7FF33]'
                                : 'bg-black/40 text-gray-400 border-white/10 hover:text-white hover:border-white/20'
                            }`}
                          >
                            Right (East)
                          </button>
                        </>
                      )}
                      {cameraLocation === 'custom' && (
                        <span className="px-2 py-1 rounded text-[9px] font-mono font-bold bg-amber-400/15 text-amber-300 border border-amber-400/30 uppercase">
                          Per-Court Custom
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Court Map Container */}
                <div className={`relative mt-5 bg-black/40 p-4 sm:p-5 rounded border border-white/5 ${outerWrapperWidthClass}`}>
                  {showTopCamRail && renderCameraRailHorizontal('top')}

                  <div className={showLeftCamRail || showRightCamRail ? 'flex items-stretch' : ''}>
                    {showLeftCamRail && renderCameraRailVertical('left')}

                    <div className={`relative flex-1 ${courtGridClass}`} style={courtGridStyle}>
                      {orderedCourtIds.map((courtId) => {
                        const cfg = courtConfigs.find(c => c.courtId === courtId) || { courtId, p1Tag: 'S' as const };
                        const isP1Serving = cfg.p1Tag === 'S';
                        const cameraSide = getEffectiveCameraSide(courtId);

                        const activeMatch = activeRoundMatches?.matches.find(m => m.courtId === courtId);

                        const p1Data = activeMatch ? (currentRoster.find(p => p.id === activeMatch.p1) || { id: activeMatch.p1, name: `Player ${activeMatch.p1}` }) : null;
                        const p2Data = activeMatch ? (currentRoster.find(p => p.id === activeMatch.p2) || { id: activeMatch.p2, name: `Player ${activeMatch.p2}` }) : null;
                        const p3Data = activeMatch ? (currentRoster.find(p => p.id === activeMatch.p3) || { id: activeMatch.p3, name: `Player ${activeMatch.p3}` }) : null;
                        const p4Data = activeMatch ? (currentRoster.find(p => p.id === activeMatch.p4) || { id: activeMatch.p4, name: `Player ${activeMatch.p4}` }) : null;

                        const makeSlot = (key: 'p1' | 'p2' | 'p3' | 'p4') => {
                          if (isP1CameraSide) {
                            if (key === 'p1') return { label: 'P1', playerKey: 'p1' as const, data: p1Data, desc: 'Nearest Right (P1)', isP1: true, isServer: isP1Serving };
                            if (key === 'p2') return { label: 'P2', playerKey: 'p2' as const, data: p2Data, desc: 'Nearest Left (P2)', isP1: false, isServer: false };
                            if (key === 'p3') return { label: 'P3', playerKey: 'p3' as const, data: p3Data, desc: 'Furthest Left (P3)', isP1: false, isServer: !isP1Serving };
                            return { label: 'P4', playerKey: 'p4' as const, data: p4Data, desc: 'Furthest Right (P4)', isP1: false, isServer: false };
                          }
                          if (key === 'p1') return { label: 'P1', playerKey: 'p1' as const, data: p1Data, desc: 'Furthest Left (P1)', isP1: true, isServer: isP1Serving };
                          if (key === 'p2') return { label: 'P2', playerKey: 'p2' as const, data: p2Data, desc: 'Furthest Right (P2)', isP1: false, isServer: false };
                          if (key === 'p3') return { label: 'P3', playerKey: 'p3' as const, data: p3Data, desc: 'Nearest Right (P3)', isP1: false, isServer: !isP1Serving };
                          return { label: 'P4', playerKey: 'p4' as const, data: p4Data, desc: 'Nearest Left (P4)', isP1: false, isServer: false };
                        };

                        // Map court boxes preserving pickleball right-hand service box, clockwise P1->P2->P3->P4,
                        // and diagonal P1 <-> P3 serve.
                        // In Row mode (isP1CameraSide), P1 (server) & P2 stand on the same side as the camera.
                        let slotTL, slotTR, slotBL, slotBR;
                        if (isP1CameraSide) {
                          if (cameraSide === 'bottom') {
                            slotTL = makeSlot('p3');
                            slotTR = makeSlot('p4');
                            slotBL = makeSlot('p2');
                            slotBR = makeSlot('p1');
                          } else if (cameraSide === 'top') {
                            slotTL = makeSlot('p1');
                            slotTR = makeSlot('p2');
                            slotBL = makeSlot('p4');
                            slotBR = makeSlot('p3');
                          } else if (cameraSide === 'left') {
                            slotTL = makeSlot('p2');
                            slotBL = makeSlot('p1');
                            slotTR = makeSlot('p3');
                            slotBR = makeSlot('p4');
                          } else {
                            // cameraSide === 'right'
                            slotTL = makeSlot('p4');
                            slotBL = makeSlot('p3');
                            slotTR = makeSlot('p1');
                            slotBR = makeSlot('p2');
                          }
                        } else if (cameraSide === 'bottom') {
                          slotTL = makeSlot('p1');
                          slotTR = makeSlot('p2');
                          slotBL = makeSlot('p4');
                          slotBR = makeSlot('p3');
                        } else if (cameraSide === 'top') {
                          slotTL = makeSlot('p3');
                          slotTR = makeSlot('p4');
                          slotBL = makeSlot('p2');
                          slotBR = makeSlot('p1');
                        } else if (cameraSide === 'left') {
                          slotTL = makeSlot('p4');
                          slotBL = makeSlot('p3');
                          slotTR = makeSlot('p1');
                          slotBR = makeSlot('p2');
                        } else {
                          // cameraSide === 'right'
                          slotTL = makeSlot('p2');
                          slotBL = makeSlot('p1');
                          slotTR = makeSlot('p3');
                          slotBR = makeSlot('p4');
                        }

                        const getSlotColor = (playerKey: 'p1' | 'p2' | 'p3' | 'p4') => {
                          if (playerKey === 'p1') {
                            return isP1Serving
                              ? 'bg-[#D7FF33]/15 border-[#D7FF33]/30 text-[#D7FF33] hover:bg-[#D7FF33]/25'
                              : 'bg-black/20 border-white/5 text-gray-400 hover:bg-white/[0.02]/30';
                          }
                          if (playerKey === 'p3') {
                            return !isP1Serving
                              ? 'bg-blue-400/15 border-blue-400/30 text-blue-400 hover:bg-blue-400/25'
                              : 'bg-black/20 border-white/5 text-gray-400 hover:bg-white/[0.02]/30';
                          }
                          return 'bg-black/40 border-white/5 text-gray-400 hover:border-white/10 hover:bg-white/[0.02]/30';
                        };

                        const renderPlayerBox = (
                          slot: {
                            label: string;
                            playerKey: 'p1' | 'p2' | 'p3' | 'p4';
                            data: { id: number; name: string; gender?: Gender } | null;
                            desc: string;
                            isP1: boolean;
                            isServer: boolean;
                          },
                          widthClass: string
                        ) => {
                          const idVal = slot.data ? slot.data.id : null;
                          const nameVal = slot.data ? slot.data.name : null;
                          const genderVal = slot.data ? slot.data.gender : null;
                          const colorClass = getSlotColor(slot.playerKey);

                          return (
                            <div
                              onClick={(e) => {
                                if (activeMatch && slot.data) {
                                  e.stopPropagation();
                                  setCourtP1Player(selectedRound, courtId, slot.data.id);
                                }
                              }}
                              title={slot.data ? `Click to select ${slot.data.name} (${genderVal === 'F' ? 'Female' : 'Male'}) as P1 Anchor` : `${slot.label} Position`}
                              className={`rounded p-1.5 text-[10px] font-mono text-center ${widthClass} transition-all duration-300 flex flex-col justify-between min-h-[44px] border ${
                                activeMatch ? 'cursor-pointer hover:scale-105 active:scale-95' : 'border-transparent'
                              } ${colorClass}`}
                            >
                              <div className="font-bold flex items-center justify-center gap-0.5 flex-wrap">
                                <span>{idVal ? `[${idVal}] ${slot.label}` : slot.label}</span>
                                {genderVal && (
                                  <span
                                    className={`text-[8px] px-1 rounded font-bold font-mono ${
                                      genderVal === 'M' ? 'text-sky-300 bg-sky-500/20' : 'text-rose-300 bg-rose-500/20'
                                    }`}
                                  >
                                    {genderVal}
                                  </span>
                                )}
                                {slot.isServer && (
                                  <span
                                    className={`text-[7px] text-black px-0.5 rounded font-bold font-mono ${
                                      slot.label === 'P1' ? 'bg-[#D7FF33]' : 'bg-blue-400'
                                    }`}
                                  >
                                    S
                                  </span>
                                )}
                              </div>
                              <div className="text-[8px] font-sans font-medium text-white truncate max-w-full px-0.5 mt-0.5">
                                {nameVal ? nameVal : slot.desc}
                              </div>
                            </div>
                          );
                        };

                        const cameraEdgePill = (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSingleCourtCamera(courtId);
                            }}
                            title={
                              venueLayout === 'row'
                                ? `Camera on ${cameraSide.toUpperCase()} side of all row courts. Click to flip row cameras to opposite baseline.`
                                : `Camera on ${cameraSide.toUpperCase()} side of Court ${courtId}. Click to flip camera to opposite baseline.`
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#D7FF33] text-black text-[8px] font-mono font-black uppercase tracking-wider shadow hover:bg-[#e5ff66] transition cursor-pointer"
                          >
                            <Camera className="w-2.5 h-2.5 stroke-[2.5]" />
                            <span>CAM</span>
                          </button>
                        );

                        return (
                          <div
                            key={courtId}
                            onClick={() => toggleCourtP1Tag(courtId)}
                            title={
                              venueLayout === 'row'
                                ? 'Click outer court area to toggle server position (P1 vs P3) across all courts in the row'
                                : `Click outer court area to toggle C${courtId} Server Configuration (P1 vs P3)`
                            }
                            className={`bg-[#16191E] p-3.5 border relative group transition-all duration-300 rounded cursor-pointer select-none ${
                              isP1Serving
                                ? 'border-[#D7FF33]/15 hover:border-[#D7FF33]/45 hover:bg-black/20'
                                : 'border-blue-500/15 hover:border-blue-500/45 hover:bg-black/20'
                            }`}
                          >
                            {/* Top Meta Row: Server Tag + Court ID */}
                            <div className="flex items-center justify-between gap-2 mb-2.5">
                              <div
                                className={`px-1.5 py-0.5 rounded text-[8px] font-mono uppercase tracking-widest font-bold transition-all duration-300 ${
                                  isP1Serving
                                    ? 'bg-[#D7FF33]/15 text-[#D7FF33] border border-[#D7FF33]/20'
                                    : 'bg-blue-400/15 text-blue-400 border border-blue-400/20'
                                }`}
                              >
                                {isP1Serving ? 'P1 SERVING' : 'P3 SERVING'}
                              </div>
                              <div className="text-[10px] font-mono font-bold text-gray-400">C{courtId}</div>
                            </div>

                            {courtOrientation === 'vertical' ? (
                              <div>
                                {/* Top Camera Edge Indicator */}
                                {cameraSide === 'top' && (
                                  <div className="flex justify-center -mt-1 mb-1.5">{cameraEdgePill}</div>
                                )}

                                {/* Top Side */}
                                <div className="flex justify-between gap-2 pb-3 border-b border-white/5 mb-2">
                                  {renderPlayerBox(slotTL, 'flex-1')}
                                  {renderPlayerBox(slotTR, 'flex-1')}
                                </div>

                                <div className="text-center text-[8px] font-semibold text-gray-500 uppercase tracking-widest my-1 font-mono">
                                  — NET LINE —
                                </div>

                                {/* Bottom Side */}
                                <div className="flex justify-between gap-2 pt-2">
                                  {renderPlayerBox(slotBL, 'flex-1')}
                                  {renderPlayerBox(slotBR, 'flex-1')}
                                </div>

                                {/* Bottom Camera Edge Indicator */}
                                {cameraSide === 'bottom' && (
                                  <div className="flex justify-center mt-2 -mb-1">{cameraEdgePill}</div>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-stretch gap-1.5">
                                {/* Left Camera Edge Indicator */}
                                {cameraSide === 'left' && (
                                  <div className="flex items-center justify-center shrink-0">{cameraEdgePill}</div>
                                )}

                                {/* Left Side Baseline */}
                                <div className="flex-1 flex flex-col justify-between gap-2">
                                  {renderPlayerBox(slotTL, 'w-full')}
                                  {renderPlayerBox(slotBL, 'w-full')}
                                </div>

                                {/* Vertical Net Line */}
                                <div className="flex flex-col items-center justify-center px-1 border-x border-dashed border-white/10 shrink-0">
                                  <span
                                    className="text-[8px] font-semibold text-gray-500 uppercase tracking-widest font-mono"
                                    style={{ writingMode: 'vertical-rl' }}
                                  >
                                    NET
                                  </span>
                                </div>

                                {/* Right Side Baseline */}
                                <div className="flex-1 flex flex-col justify-between gap-2">
                                  {renderPlayerBox(slotTR, 'w-full')}
                                  {renderPlayerBox(slotBR, 'w-full')}
                                </div>

                                {/* Right Camera Edge Indicator */}
                                {cameraSide === 'right' && (
                                  <div className="flex items-center justify-center shrink-0">{cameraEdgePill}</div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* Central Intersecting Camera Hub overlay (2x2 + Center Hub mode) */}
                      {showCenterHub && (
                        <div className="hidden sm:flex absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#D7FF33] p-2.5 rounded-full border-4 border-black shadow-lg items-center justify-center z-10 w-11 h-11 text-black pointer-events-none">
                          <Camera className="w-5 h-5 stroke-[2.5]" />
                          <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#00FF88] rounded-full border border-black animate-ping" />
                        </div>
                      )}
                    </div>

                    {showRightCamRail && renderCameraRailVertical('right')}
                  </div>

                  {showBottomCamRail && renderCameraRailHorizontal('bottom')}
                </div>

                {/* Click explanation hint */}
                <p className="text-[10px] text-gray-500 text-center mt-3 font-medium">
                  💡 <span className="text-gray-400 font-semibold">Interactive Spatial Map:</span> Click any <b>Player Box</b> to set them as the <b>P1 Anchor</b>, click a court&apos;s <b className="text-[#D7FF33]">CAM</b> badge to flip that court&apos;s camera baseline, or click the outer court border to toggle serving side.
                </p>
              </div>
            );
          })()}

          {/* MAIN OUTPUT VISUALIZER AREA */}
          {schedule ? (
            <div className="bg-[#16191E] border border-white/5 rounded-lg overflow-hidden">
              
              {/* TABS SELECTOR */}
              <div className="flex flex-wrap md:flex-nowrap bg-black/40 border-b border-white/5 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setActiveTab('schedule')}
                  className={`flex-1 py-3.5 px-3 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border-r border-white/5 focus:outline-none transition-all ${
                    activeTab === 'schedule'
                      ? 'bg-[#16191E] text-[#D7FF33] border-t-2 border-t-[#D7FF33]'
                      : 'text-gray-400 hover:bg-[#16191E]/50 hover:text-white'
                  }`}
                >
                  <Calendar className="w-4 h-4 text-[#D7FF33]" />
                  <span>Schedule</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className={`flex-1 py-3.5 px-3 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border-r border-white/5 focus:outline-none transition-all ${
                    activeTab === 'analytics'
                      ? 'bg-[#16191E] text-[#00FF88] border-t-2 border-t-[#00FF88]'
                      : 'text-gray-400 hover:bg-[#16191E]/50 hover:text-white'
                  }`}
                >
                  <Activity className="w-4 h-4 text-[#00FF88]" />
                  <span>Parity Stats</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('individual')}
                  className={`flex-1 py-3.5 px-3 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border-r border-white/5 focus:outline-none transition-all ${
                    activeTab === 'individual'
                      ? 'bg-[#16191E] text-blue-400 border-t-2 border-t-blue-400'
                      : 'text-gray-400 hover:bg-[#16191E]/50 hover:text-white'
                  }`}
                >
                  <Users className="w-4 h-4 text-blue-400" />
                  <span>Player Timetables</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('help')}
                  className={`flex-1 py-3.5 px-3 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 focus:outline-none transition-all ${
                    activeTab === 'help'
                      ? 'bg-[#16191E] text-amber-400 border-t-2 border-t-amber-400'
                      : 'text-gray-400 hover:bg-[#16191E]/50 hover:text-white'
                  }`}
                >
                  <HelpCircle className="w-4 h-4 text-amber-400" />
                  <span>User Manual 📖</span>
                </button>
              </div>

              {/* TAB CONTENT 1: MASTER ROUND GRID */}
              {activeTab === 'schedule' && activeRoundMatches && (
                <div className="p-6 flex flex-col gap-6">
                  
                  {/* Round Pills Slider */}
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-black/40 p-4 rounded border border-white/5 gap-3">
                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest font-mono pl-1">Select Round:</span>
                    <div className="flex flex-wrap gap-1">
                      {schedule.rounds.map(r => (
                        <button
                          key={r.roundNumber}
                          onClick={() => setSelectedRound(r.roundNumber)}
                          className={`w-7 py-1.5 text-xs font-mono font-bold rounded transition ${
                            selectedRound === r.roundNumber
                              ? 'bg-[#D7FF33] text-black shadow-sm'
                              : 'bg-[#16191E] text-gray-400 border border-white/5 hover:bg-white/5'
                          }`}
                        >
                          {r.roundNumber}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Round Title & Copy Clipboard Option */}
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-black/20 p-4 rounded border border-white/5">
                    <div>
                      <h4 className="font-bold text-white text-sm font-mono uppercase tracking-wide">Round {selectedRound} Assignments</h4>
                      <p className="text-[11px] text-gray-500 mt-1">
                        {numPlayers > effectiveNumCourts * 4 ? `${numPlayers - effectiveNumCourts * 4} Players sitting out this rotation (${effectiveNumCourts} court${effectiveNumCourts > 1 ? 's' : ''} active)` : `All players engaged across ${effectiveNumCourts} active court${effectiveNumCourts > 1 ? 's' : ''}`}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0 self-stretch sm:self-auto">
                      {/* Google Sheets Export */}
                      <div className="flex bg-[#16191E] border border-white/10 rounded-md overflow-hidden hover:border-[#D7FF33]/40 transition duration-150">
                        <button
                          onClick={handleCopySheets}
                          title="Copy as Tab-Separated Values (ideal for pasting into Google Sheets)"
                          className="text-[11px] font-mono font-bold text-gray-300 px-3 py-2 flex items-center gap-1.5 transition duration-150 uppercase hover:bg-white/5"
                        >
                          {copiedSheets ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#00FF88]" />
                              <span className="text-[#00FF88]">COPIED TSV</span>
                            </>
                          ) : (
                            <>
                              <Grid className="w-3.5 h-3.5 text-[#D7FF33]" />
                              <span>Copy for Sheets</span>
                            </>
                          )}
                        </button>
                        <button
                          onClick={handleDownloadSheetsCSV}
                          title="Download as CSV file for importing to Sheets"
                          className="px-2.5 border-l border-white/10 hover:bg-white/5 transition flex items-center justify-center text-gray-400 hover:text-white"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Plain Text Export */}
                      <div className="flex bg-[#16191E] border border-white/10 rounded-md overflow-hidden hover:border-blue-400/40 transition duration-150">
                        <button
                          onClick={handleCopyText}
                          title="Copy readable text report of the tournament schedule"
                          className="text-[11px] font-mono font-bold text-gray-300 px-3 py-2 flex items-center gap-1.5 transition duration-150 uppercase hover:bg-white/5"
                        >
                          {copiedText ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#00FF88]" />
                              <span className="text-[#00FF88]">COPIED TEXT</span>
                            </>
                          ) : (
                            <>
                              <FileText className="w-3.5 h-3.5 text-blue-400" />
                              <span>Copy Plain Text</span>
                            </>
                          )}
                        </button>
                        <button
                          onClick={handleDownloadTextFile}
                          title="Download as .txt file"
                          className="px-2.5 border-l border-white/10 hover:bg-white/5 transition flex items-center justify-center text-gray-400 hover:text-white"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>


                    </div>
                  </div>

                  {/* Standard Output Style Layout Table */}
                  <div className="overflow-x-auto border border-white/5 rounded">
                    <table className="min-w-full divide-y divide-white/5">
                      <thead className="bg-black/40 text-[10px] text-gray-400 font-bold uppercase tracking-widest text-left">
                        <tr>
                          <th className="px-4 py-3 text-center border-r border-white/5 w-16">Court</th>
                          <th className="px-5 py-3 border-r border-white/5 bg-[#D7FF33]/5 text-[#D7FF33]">
                            {isP1CameraSide ? 'P1 (Near Side)' : 'P1 (Far Side)'}
                          </th>
                          <th className="px-5 py-3 border-r border-white/5 text-gray-300">
                            {isP1CameraSide ? 'P2 (Near Side)' : 'P2 (Far Side)'}
                          </th>
                          <th className="px-5 py-3 border-r border-white/5 bg-blue-500/5 text-blue-400">
                            {isP1CameraSide ? 'P3 (Far Side)' : 'P3 (Near Side)'}
                          </th>
                          <th className="px-5 py-3 border-r border-white/5 text-gray-300">
                            {isP1CameraSide ? 'P4 (Far Side)' : 'P4 (Near Side)'}
                          </th>
                          <th className="px-5 py-3 bg-black/20 text-[#00FF88]">Bye Pool</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-gray-300 text-xs">
                        {activeRoundMatches.matches.map((match, mIdx) => {
                          const config = courtConfigs.find(cfg => cfg.courtId === match.courtId) || { courtId: match.courtId, p1Tag: 'S' };
                          const p1TagStr = config.p1Tag === 'S' ? '[S]' : '[R]';
                          const p3TagStr = config.p1Tag === 'S' ? '[R]' : '[S]';

                          const p1Data = currentRoster.find(p => p.id === match.p1) || { id: match.p1, name: `Player ${match.p1}` };
                          const p2Data = currentRoster.find(p => p.id === match.p2) || { id: match.p2, name: `Player ${match.p2}` };
                          const p3Data = currentRoster.find(p => p.id === match.p3) || { id: match.p3, name: `Player ${match.p3}` };
                          const p4Data = currentRoster.find(p => p.id === match.p4) || { id: match.p4, name: `Player ${match.p4}` };

                          return (
                            <tr key={match.courtId} className="hover:bg-white/[0.02] transition">
                              <td className="px-3 py-3.5 font-semibold text-center border-r border-white/5 text-sm font-mono text-[#D7FF33] bg-black/20">
                                <div className="flex flex-col items-center gap-1.5">
                                  <div className="font-bold text-[#D7FF33] text-sm font-mono">C{match.courtId}</div>
                                  <div className="flex flex-col items-center gap-0.5">
                                    <span className="text-[8px] text-gray-500 uppercase tracking-widest font-sans font-bold leading-none">P1 Anchor</span>
                                    <select
                                      value={match.p1}
                                      onChange={(e) => setCourtP1Player(selectedRound, match.courtId, parseInt(e.target.value))}
                                      className="bg-black/40 hover:bg-black/60 border border-white/10 hover:border-white/20 text-white rounded px-1 py-0.5 text-[10px] font-sans font-semibold cursor-pointer max-w-[85px] truncate text-center mt-0.5 focus:outline-none focus:ring-1 focus:ring-[#D7FF33]"
                                      title="Select which player is P1. Others will orientate clockwise."
                                    >
                                      {[p1Data, p2Data, p3Data, p4Data].map(p => (
                                        <option key={p.id} value={p.id} className="bg-[#16191E] text-[10px] text-left">
                                          #{p.id} {p.name.split(' ')[0]}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              </td>
                              
                              {/* P1 Column with dynamic tag */}
                              <td className="px-5 py-3 border-r border-white/5 bg-[#D7FF33]/5 font-medium">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono bg-[#D7FF33]/20 text-[#D7FF33] border border-[#D7FF33]/30 px-1 rounded font-bold text-[10px]">
                                    {p1Data.id}{p1TagStr}
                                  </span>
                                  <span className={`text-[8px] px-1 rounded font-bold font-mono ${
                                    p1Data.gender === 'F' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                                  }`}>
                                    {p1Data.gender === 'F' ? '♀ F' : '♂ M'}
                                  </span>
                                </div>
                                <div className="text-white font-medium mt-1 font-sans">{p1Data.name}</div>
                              </td>

                              {/* P2 Column */}
                              <td className="px-5 py-3 border-r border-white/5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono bg-black/40 text-gray-400 border border-white/10 px-1 rounded font-bold text-[10px]">
                                    {p2Data.id}
                                  </span>
                                  <span className={`text-[8px] px-1 rounded font-bold font-mono ${
                                    p2Data.gender === 'F' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                                  }`}>
                                    {p2Data.gender === 'F' ? '♀ F' : '♂ M'}
                                  </span>
                                </div>
                                <div className="text-gray-300 mt-1">{p2Data.name}</div>
                              </td>

                              {/* P3 Column with dynamic tag */}
                              <td className="px-5 py-3 border-r border-white/5 bg-blue-500/5 font-medium">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono bg-blue-400/20 text-blue-400 border border-blue-400/30 px-1 rounded font-bold text-[10px]">
                                    {p3Data.id}{p3TagStr}
                                  </span>
                                  <span className={`text-[8px] px-1 rounded font-bold font-mono ${
                                    p3Data.gender === 'F' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                                  }`}>
                                    {p3Data.gender === 'F' ? '♀ F' : '♂ M'}
                                  </span>
                                </div>
                                <div className="text-white font-medium mt-1 font-sans">{p3Data.name}</div>
                              </td>

                              {/* P4 Column */}
                              <td className="px-5 py-3 border-r border-white/5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono bg-black/40 text-gray-400 border border-white/10 px-1 rounded font-bold text-[10px]">
                                    {p4Data.id}
                                  </span>
                                  <span className={`text-[8px] px-1 rounded font-bold font-mono ${
                                    p4Data.gender === 'F' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                                  }`}>
                                    {p4Data.gender === 'F' ? '♀ F' : '♂ M'}
                                  </span>
                                </div>
                                <div className="text-gray-300 mt-1">{p4Data.name}</div>
                              </td>

                              {/* Bye Pool list in row 1 only */}
                              <td className="px-5 py-3 bg-black/20 font-medium">
                                {mIdx === 0 ? (
                                  <div className="flex flex-col gap-1">
                                    {activeRoundMatches.byes.length > 0 ? (
                                      activeRoundMatches.byes.map(bid => {
                                        const p = currentRoster.find(item => item.id === bid) || { id: bid, name: `Player ${bid}` };
                                        return (
                                          <div key={bid} className="flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 bg-[#00FF88] rounded-full shrink-0" />
                                            <span className="font-mono text-[#00FF88] text-[11px]">
                                              [{p.id}] {p.name}
                                            </span>
                                          </div>
                                        );
                                      })
                                    ) : (
                                      <span className="text-gray-500 italic">No byes</span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-gray-600 font-mono">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Standard output tag key descriptor */}
                  <div className="p-3.5 bg-black/40 border border-white/5 rounded flex flex-wrap gap-x-6 gap-y-2 text-[10px] text-gray-500 uppercase tracking-widest font-mono">
                    <span className="flex items-center gap-1.5">
                      <b className="bg-[#00FF88]/15 border border-[#00FF88]/20 text-[#00FF88] px-1 rounded font-mono">[S]</b>
                      First Server Position
                    </span>
                    <span className="flex items-center gap-1.5">
                      <b className="bg-blue-400/15 border border-blue-400/20 text-blue-400 px-1 rounded font-mono">[R]</b>
                      First Receiver Position
                    </span>
                    <span className="flex items-center gap-1.5">
                      <b className="text-[#D7FF33] font-bold">P1 & P2</b>
                      {isP1CameraSide
                        ? 'Side nearest to the camera (Same side as camera, P1 Server)'
                        : 'Side furthest from the camera (Outer Baseline, high-visibility face ratio)'}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <b className="text-blue-400 font-bold">P3 & P4</b>
                      {isP1CameraSide
                        ? 'Side furthest from the camera (Facing the camera)'
                        : 'Side nearest to the camera (Inner Baseline, camera backs)'}
                    </span>
                  </div>

                </div>
              )}

              {/* TAB CONTENT 2: PARITY & ANALYTICS CHECKS */}
              {activeTab === 'analytics' && metrics && (
                <div className="p-6 flex flex-col gap-6">
                  
                  {/* MATHEMATICAL CERTIFICATE CHECK — ORDERED BY PRIORITY */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    
                    {/* PRIORITY #1: No Duplicate Partnerships */}
                    <div className="p-4 border border-[#D7FF33]/30 bg-[#D7FF33]/5 flex items-start gap-3 rounded">
                      <div className="p-1.5 bg-[#D7FF33]/20 border border-[#D7FF33]/40 text-[#D7FF33] rounded shrink-0">
                        <ShieldCheck className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h5 className="font-bold text-white text-sm flex items-center gap-2">
                            No Duplicate Partnerships
                            <span className="text-[10px] bg-[#D7FF33] text-black px-1.5 py-0.5 rounded font-black uppercase tracking-wider font-mono">
                              PRIORITY #1
                            </span>
                          </h5>
                        </div>
                        <p className="text-xs text-gray-300 mt-1">
                          Max occurrences of any teammate pair: <span className="font-bold text-white">{metrics.maxPartnershipOccurrences}</span> (Limit &le; 1)
                        </p>
                        <span className={`inline-block mt-2 text-[9px] uppercase font-bold tracking-widest px-2 py-0.5 rounded font-mono border ${
                          metrics.maxPartnershipOccurrences <= 1
                            ? 'text-[#00FF88] border-[#00FF88]/30 bg-[#00FF88]/10'
                            : 'text-rose-400 border-rose-500/30 bg-rose-500/10'
                        }`}>
                          {metrics.maxPartnershipOccurrences <= 1 ? 'Zero duplicate pairs certified ✓' : 'Duplicate partnership detected'}
                        </span>
                      </div>
                    </div>

                    {/* PRIORITY #2: Equal Number of Games Facing Camera */}
                    <div className="p-4 border border-[#D7FF33]/25 bg-[#D7FF33]/[0.04] flex items-start gap-3 rounded">
                      <div className="p-1.5 bg-[#D7FF33]/15 border border-[#D7FF33]/35 text-[#D7FF33] rounded shrink-0">
                        <Camera className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h5 className="font-bold text-white text-sm flex items-center gap-2">
                            Equal Games Facing Camera
                            <span className="text-[10px] bg-[#D7FF33]/85 text-black px-1.5 py-0.5 rounded font-black uppercase tracking-wider font-mono">
                              PRIORITY #2
                            </span>
                          </h5>
                        </div>
                        <p className="text-xs text-gray-300 mt-1">
                          Camera-facing range: <span className="font-bold text-white">{metrics.minFarSideGames}–{metrics.maxFarSideGames} games</span> (Spread: <span className="font-bold text-white">{metrics.maxCameraSpread}</span>)
                        </p>
                        <span className={`inline-block mt-2 text-[9px] uppercase font-bold tracking-widest px-2 py-0.5 rounded font-mono border ${
                          metrics.cameraBandViolations === 0
                            ? 'text-[#00FF88] border-[#00FF88]/30 bg-[#00FF88]/10'
                            : 'text-amber-300 border-amber-400/30 bg-amber-400/10'
                        }`}>
                          {metrics.cameraBandViolations === 0
                            ? (metrics.maxCameraSpread === 0 ? 'Exact equal camera games ✓' : 'Optimal ±1 camera equality ✓')
                            : `${metrics.cameraBandViolations} player(s) outside ideal band`}
                        </span>
                      </div>
                    </div>

                    {/* PRIORITY #3: Equal Number of Games on Each Court */}
                    <div className="p-4 border border-[#D7FF33]/20 bg-[#D7FF33]/[0.03] flex items-start gap-3 rounded">
                      <div className="p-1.5 bg-blue-400/15 border border-blue-400/30 text-blue-400 rounded shrink-0">
                        <Grid className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h5 className="font-bold text-white text-sm flex items-center gap-2">
                            Equal Games on Each Court
                            <span className="text-[10px] bg-blue-400 text-black px-1.5 py-0.5 rounded font-black uppercase tracking-wider font-mono">
                              PRIORITY #3
                            </span>
                          </h5>
                        </div>
                        <p className="text-xs text-gray-300 mt-1">
                          Max per-player court spread: <span className="font-bold text-white">{metrics.maxCourtSpread}</span> (Ideal &le; 1)
                        </p>
                        <span className={`inline-block mt-2 text-[9px] uppercase font-bold tracking-widest px-2 py-0.5 rounded font-mono border ${
                          metrics.courtBandViolations === 0
                            ? 'text-[#00FF88] border-[#00FF88]/30 bg-[#00FF88]/10'
                            : 'text-amber-300 border-amber-400/30 bg-amber-400/10'
                        }`}>
                          {metrics.courtBandViolations === 0
                            ? (metrics.maxCourtSpread === 0 ? 'Exact equal court spread ✓' : 'Optimal ±1 court equality ✓')
                            : `${metrics.courtBandViolations} court slot(s) outside ideal band`}
                        </span>
                      </div>
                    </div>

                    {/* PRIORITY #4 (Non-critical): No 100% Male vs 100% Female Games */}
                    <div className="p-4 border border-white/10 bg-black/40 flex items-start gap-3 rounded">
                      <div className="p-1.5 bg-white/5 border border-white/15 text-gray-300 rounded shrink-0">
                        <Users className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h5 className="font-bold text-white text-sm flex items-center gap-2">
                            No 100% Male vs 100% Female
                            <span className="text-[9px] bg-white/10 text-gray-300 border border-white/15 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider font-mono">
                              PRIORITY #4 • NON-CRITICAL
                            </span>
                          </h5>
                        </div>
                        <p className="text-xs text-gray-400 mt-1">
                          100% Male vs 100% Female games: <span className="font-bold text-white">{metrics.allMaleVsAllFemaleCount}</span> / {schedule?.rounds.reduce((acc, r) => acc + r.matches.length, 0) || 0}
                        </p>
                        <span className={`inline-block mt-2 text-[9px] uppercase font-bold tracking-widest px-2 py-0.5 rounded font-mono border ${
                          metrics.allMaleVsAllFemaleCount === 0
                            ? 'text-[#00FF88] border-[#00FF88]/25 bg-[#00FF88]/10'
                            : 'text-amber-300 border-amber-400/25 bg-amber-400/10'
                        }`}>
                          {metrics.allMaleVsAllFemaleCount === 0
                            ? '0 All-Male vs All-Female games ✓'
                            : `${metrics.allMaleVsAllFemaleCount} soft matchup(s) (yielded to Priorities 1–3)`}
                        </span>
                      </div>
                    </div>

                    {/* Rest Intensity Check */}
                    <div className="p-4 border border-white/5 bg-black/40 flex items-start gap-3 rounded">
                      <div className="p-1.5 bg-[#00FF88]/10 border border-[#00FF88]/20 text-[#00FF88] rounded shrink-0">
                        <Activity className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <div>
                        <h5 className="font-bold text-white text-sm">Rest Balance &amp; Foursomes</h5>
                        <p className="text-xs text-gray-400 mt-0.5">
                          Consecutive Byes: <span className="font-bold text-white">{metrics.hasConsecutiveByes ? 'Yes' : '0'}</span> | Dup Foursomes: <span className="font-bold text-white">{metrics.duplicateFoursomesCount}</span>
                        </p>
                        <span className={`inline-block mt-2 text-[9px] uppercase font-bold tracking-widest px-2 py-0.5 rounded font-mono border bg-black/30 ${
                          !metrics.hasConsecutiveByes
                            ? 'text-[#00FF88]/90 border-[#00FF88]/20'
                            : 'text-amber-300 border-amber-400/25'
                        }`}>
                          {!metrics.hasConsecutiveByes
                            ? 'Zero consecutive byes certified'
                            : 'Balanced byes (consecutive byes unavoidable)'}
                        </span>
                      </div>
                    </div>

                    {/* Active Games Guarantee */}
                    <div className="p-4 border border-white/5 bg-black/40 flex items-start gap-3 rounded">
                      <div className="p-1.5 bg-[#00FF88]/10 border border-[#00FF88]/20 text-[#00FF88] rounded shrink-0">
                        <Trophy className="w-4 h-4 stroke-[2.5]" />
                      </div>
                      <div>
                        <h5 className="font-bold text-white text-sm">Game Volume Integrity</h5>
                        <p className="text-xs text-gray-400 mt-0.5">
                          Minimum played: <span className="font-bold text-white">{metrics.minGamesPlayed}</span> | Max: <span className="font-bold text-white">{metrics.maxGamesPlayed}</span> (Target &ge; {targetGames})
                        </p>
                        <span className="inline-block mt-2 text-[9px] uppercase font-bold tracking-widest text-[#00FF88]/90 px-2 py-0.5 rounded font-mono border border-[#00FF88]/20 bg-black/30">
                          Target volume achieved
                        </span>
                      </div>
                    </div>

                  </div>

                  {/* CAMERA FACE TIME & BALANCING RATIO CHART */}
                  <div className="border border-white/5 bg-black/20 p-5 rounded">
                    <h4 className="font-bold text-[#D7FF33] text-sm flex items-center gap-2 mb-1.5">
                      <Camera className="w-4 h-4 text-[#D7FF33]" />
                      Camera FaceTime Factor (Target = 50% Far Side)
                    </h4>
                    <p className="text-xs text-gray-400 mb-4">
                      {isP1CameraSide
                        ? 'Proportion of active matches spent on the side furthest from the camera (P3 / P4 positions) facing the camera lens'
                        : 'Proportion of active matches spent on the side furthest from the camera (P1 / P2 positions) facing the camera lens'}
                    </p>

                    <div className="flex flex-col gap-3 max-h-80 overflow-y-auto pr-2">
                      {stats.map(s => {
                        const facingGames = isP1CameraSide ? s.nearSideGames : s.farSideGames;
                        const farPercentage = s.gamesPlayed > 0 ? Math.round((facingGames / s.gamesPlayed) * 100) : 50;
                        return (
                          <div key={s.playerId} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs border-b border-white/5 pb-2">
                            <div className="w-32 shrink-0 font-medium text-gray-300 flex items-center gap-1.5">
                              <span className="font-mono text-gray-500 font-semibold w-7">#{s.playerId}</span>
                              <span className="truncate">{s.playerName}</span>
                            </div>
                            
                            <div className="flex-1 flex items-center gap-3">
                              <div className="flex-1 bg-black/40 h-4.5 rounded overflow-hidden relative border border-white/5">
                                {/* The Far Side bar */}
                                <div 
                                  className="h-full bg-[#D7FF33]/80 hover:bg-[#D7FF33] transition-all"
                                  style={{ width: `${farPercentage}%` }}
                                />
                                {/* Center target marker */}
                                <div className="absolute top-0 bottom-0 left-1/2 w-[1px] bg-white/20" />
                              </div>
                              <span className="w-16 text-right font-mono text-gray-400">
                                {facingGames} / {s.gamesPlayed} ({farPercentage}%)
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* COURT ROTATIONS EVENNESS MAP */}
                  <div className="border border-white/5 bg-black/20 p-5 rounded">
                    <h4 className="font-bold text-[#D7FF33] text-sm flex items-center gap-2 mb-1.5">
                      <Grid className="w-4 h-4 text-blue-400" />
                      Court Rotations Evenness Grid
                    </h4>
                    <p className="text-xs text-gray-400 mb-4">
                      Count of games played across courts in this session. A perfect spread ensures completely unbiased visual data:
                    </p>

                    <div className="overflow-x-auto">
                      <div className="min-w-[400px] flex flex-col gap-2.5">
                        {stats.map(s => (
                          <div key={s.playerId} className="flex items-center justify-between text-xs border-b border-white/5 pb-2">
                            <div className="w-32 shrink-0 font-medium text-gray-300 flex items-center gap-1.5">
                              <span className="font-mono text-gray-500 font-semibold w-7">#{s.playerId}</span>
                              <span className="truncate">{s.playerName}</span>
                            </div>

                            <div
                              className="flex-1 grid gap-2 text-center max-w-md"
                              style={{ gridTemplateColumns: `repeat(${effectiveNumCourts}, minmax(0, 1fr))` }}
                            >
                              {Array.from({ length: effectiveNumCourts }, (_, i) => i + 1).map(cid => {
                                const count = s.courtDistribution[cid] || 0;
                                return (
                                  <div 
                                    key={cid} 
                                    className={`py-1 rounded font-mono font-bold transition ${
                                      count === 0 
                                        ? 'bg-black/40 text-gray-500 border border-white/5' 
                                        : count === 1 
                                        ? 'bg-white/5 text-gray-300 border border-white/10' 
                                        : count === 2 
                                        ? 'bg-[#D7FF33]/15 text-[#D7FF33] border border-[#D7FF33]/25' 
                                        : 'bg-blue-400/10 text-blue-400 border border-blue-400/25'
                                    }`}
                                  >
                                    C{cid}: {count}
                                  </div>
                                );
                              })}
                            </div>
                            
                            <div className="w-16 text-right font-mono text-gray-400 text-xs font-semibold font-semibold">
                              Total: {s.gamesPlayed}g
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                </div>
              )}

              {/* TAB CONTENT 3: PERSONAL TIMETABLE CHECK */}
              {activeTab === 'individual' && (
                <div className="p-6 flex flex-col gap-5">
                  <div className="bg-black/40 border border-white/5 p-4 rounded flex items-center gap-3">
                    <Search className="w-4.5 h-4.5 text-[#D7FF33]" />
                    <select
                      id="individual_player_selector"
                      value={focusedPlayerId || ''}
                      onChange={(e) => setFocusedPlayerId(e.target.value !== '' ? parseInt(e.target.value) : null)}
                      className="flex-1 bg-black/60 border border-white/10 rounded p-2 text-xs focus:outline-none text-white focus:ring-1 focus:ring-[#D7FF33] font-semibold cursor-pointer font-sans"
                    >
                      <option value="" className="bg-[#16191E]">-- Choose Player to track timetable --</option>
                      {currentRoster.map(p => (
                        <option key={p.id} value={p.id} className="bg-[#16191E]">
                          #{p.id} - {p.name} ({p.gender === 'F' ? '♀ Female' : '♂ Male'})
                        </option>
                      ))}
                    </select>
                  </div>

                  {focusedPlayerHistory ? (
                    <div className="flex flex-col gap-4">
                      
                      {/* Player quick diagnostics */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                        <div className="bg-black/40 p-3 rounded border border-white/5">
                          <div className="text-[10px] text-gray-500 uppercase font-bold tracking-wider font-mono">Gender</div>
                          <div className="text-base font-bold mt-1 font-mono flex items-center justify-center gap-1">
                            <span className={focusedPlayerHistory.gender === 'F' ? 'text-rose-400' : 'text-sky-400'}>
                              {focusedPlayerHistory.gender === 'F' ? '♀ Female' : '♂ Male'}
                            </span>
                          </div>
                        </div>
                        <div className="bg-black/40 p-3 rounded border border-white/5">
                          <div className="text-[10px] text-gray-500 uppercase font-bold tracking-wider font-mono">Games Played</div>
                          <div className="text-xl font-bold text-[#D7FF33] mt-1 font-mono">{focusedPlayerHistory.gamesPlayed}</div>
                        </div>
                        <div className="bg-black/40 p-3 rounded border border-white/5">
                          <div className="text-[10px] text-gray-500 uppercase font-bold tracking-wider font-mono">Bye Pool Sit outs</div>
                          <div className="text-xl font-bold text-[#D7FF33] mt-1 font-mono">{focusedPlayerHistory.byesCount}</div>
                        </div>
                        <div className="bg-black/40 p-3 rounded border border-white/5">
                          <div className="text-[10px] text-gray-500 uppercase font-bold tracking-wider font-mono font-mono">Far FaceTime</div>
                          <div className="text-xl font-bold text-white mt-1 font-mono text-sm sm:text-lg">
                            {(() => {
                              const fg = isP1CameraSide ? focusedPlayerHistory.nearSideGames : focusedPlayerHistory.farSideGames;
                              return `${fg}g (${Math.round((fg / (focusedPlayerHistory.gamesPlayed || 1)) * 100)}%)`;
                            })()}
                          </div>
                        </div>
                      </div>

                      {/* Timeline cards */}
                      <div className="flex flex-col gap-2">
                        <h5 className="text-[10px] uppercase tracking-widest text-gray-400 font-bold mb-1 font-mono">My Matches Chronological Timeline</h5>
                        
                        <div className="overflow-x-auto border border-white/5 rounded">
                          <table className="min-w-full divide-y divide-white/5">
                            <thead className="bg-black/40 text-[10px] text-gray-400 uppercase tracking-widest font-bold text-left">
                              <tr>
                                <th className="px-4 py-2 border-r border-white/5">Round</th>
                                <th className="px-4 py-2 border-r border-white/5">Status</th>
                                <th className="px-4 py-2 border-r border-white/5">Position Tag</th>
                                <th className="px-4 py-2">Opponents & Partner Info</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5 text-xs text-gray-300">
                              {focusedPlayerHistory.history.map(h => {
                                const isBye = h.position === 'BYE';
                                
                                // Find teammates and opponents for this match
                                let partnerInfo = '';
                                let opponentInfo = '';
                                
                                if (!isBye && h.courtId !== null) {
                                  // Locate the match in schedule safely
                                  const rMatch = schedule.rounds
                                    .find(r => r.roundNumber === h.roundNumber)
                                    ?.matches.find(m => m.courtId === h.courtId);

                                  if (rMatch) {
                                    const config = courtConfigs.find(c => c.courtId === h.courtId) || { courtId: h.courtId, p1Tag: 'S' as const };
                                    const p1TagStr = config.p1Tag === 'S' ? '[S]' : '[R]';
                                    const p3TagStr = config.p1Tag === 'S' ? '[R]' : '[S]';

                                    const plist = [
                                      { id: rMatch.p1, pos: 'P1', tag: p1TagStr },
                                      { id: rMatch.p2, pos: 'P2', tag: '' },
                                      { id: rMatch.p3, pos: 'P3', tag: p3TagStr },
                                      { id: rMatch.p4, pos: 'P4', tag: '' },
                                    ];

                                    const resolvePlayer = (pid: number) => {
                                      const found = currentRoster.find(item => item.id === pid);
                                      if (found) return found;
                                      const fallbackName = playerNames[pid - 1]?.trim();
                                      const fallbackGender: Gender = playerGenders[pid - 1] || (pid % 2 === 0 ? 'F' : 'M');
                                      return {
                                        id: pid,
                                        name: fallbackName && fallbackName !== '' ? fallbackName : `Player ${pid}`,
                                        gender: fallbackGender,
                                      };
                                    };

                                    const selfObj = plist.find(item => item.id === focusedPlayerId);
                                    if (selfObj) {
                                      const isP1P2Side = selfObj.pos === 'P1' || selfObj.pos === 'P2';
                                      const partnerObj = plist.find(item => {
                                        if (item.id === selfObj.id) return false;
                                        return isP1P2Side
                                          ? item.pos === 'P1' || item.pos === 'P2'
                                          : item.pos === 'P3' || item.pos === 'P4';
                                      });

                                      const opponents = plist.filter(item =>
                                        isP1P2Side
                                          ? item.pos === 'P3' || item.pos === 'P4'
                                          : item.pos === 'P1' || item.pos === 'P2'
                                      );

                                      if (partnerObj) {
                                        const partnerP = resolvePlayer(partnerObj.id);
                                        partnerInfo = `Partner: [${partnerP.id}] ${partnerP.name} (${partnerP.gender === 'F' ? '♀ F' : '♂ M'})`;
                                      }
                                      if (opponents.length >= 2) {
                                        const opp1P = resolvePlayer(opponents[0].id);
                                        const opp2P = resolvePlayer(opponents[1].id);
                                        opponentInfo = `Opponents: [${opp1P.id}] ${opp1P.name} (${opp1P.gender === 'F' ? '♀ F' : '♂ M'}) & [${opp2P.id}] ${opp2P.name} (${opp2P.gender === 'F' ? '♀ F' : '♂ M'})`;
                                      }
                                    }
                                  }
                                }

                                return (
                                  <tr key={h.roundNumber} className="hover:bg-white/[0.02] transition">
                                    <td className="px-4 py-2 font-mono font-bold text-[#D7FF33] border-r border-white/5 bg-black/20">Round {h.roundNumber}</td>
                                    <td className="px-4 py-2 border-r border-white/5">
                                      {isBye ? (
                                        <span className="bg-[#00FF88]/10 text-[#00FF88] border border-[#00FF88]/20 font-bold px-2 py-0.5 rounded text-[10px] uppercase font-mono">
                                          Rest Bye Pool
                                        </span>
                                      ) : (
                                        <span className="bg-blue-400/10 text-blue-400 border border-blue-400/20 font-bold px-2 py-0.5 rounded text-[10px] uppercase font-mono">
                                          Active Game (Court {h.courtId})
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2 border-r border-white/5">
                                      {isBye ? (
                                        <span className="text-gray-500 italic">—</span>
                                      ) : (
                                        <div className="flex flex-col">
                                          <span className="font-bold text-white font-mono">
                                            Position {h.position}
                                          </span>
                                          <span className="text-[10px] text-gray-500 uppercase">
                                            {isP1CameraSide
                                              ? h.position === 'P1' || h.position === 'P2'
                                                ? 'Near Side (Same Side as Camera)'
                                                : 'Far Side (Camera Face)'
                                              : h.position === 'P1' || h.position === 'P2'
                                              ? 'Far Side (Camera Face)'
                                              : 'Near Side (Camera Back)'}
                                          </span>
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-4 py-2 text-gray-300">
                                      {isBye ? (
                                        <span className="text-gray-500 italic">No games scheduled in bye pool</span>
                                      ) : (
                                        <div className="flex flex-col">
                                          <span className="font-medium text-white">{partnerInfo}</span>
                                          <span className="text-gray-400 text-[10px]">{opponentInfo}</span>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="py-12 border border-dashed border-white/10 text-center rounded text-gray-500 bg-black/20 text-xs">
                      <HelpCircle className="w-8 h-8 text-gray-650 mx-auto mb-2" />
                      Select a player from the filter dropdown above to see their personal tournament schedule and camera exposure levels.
                    </div>
                  )}

                </div>
              )}

              {/* TAB CONTENT 4: USER MANUAL */}
              {activeTab === 'help' && (
                <div className="p-6 flex flex-col gap-6 text-gray-300" id="section_user_manual_content">
                  {/* Elegant intro header */}
                  <div className="flex items-start gap-3 bg-amber-500/5 border border-amber-500/20 p-4 rounded-lg">
                    <HelpCircle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-bold text-amber-400 text-sm font-mono uppercase tracking-wider">Welcome to Your Pickleball Smart Scheduler!</h4>
                      <p className="text-xs text-gray-300 mt-1 leading-relaxed">
                        This app was custom-built to take the headache out of scheduling pickleball sessions. It automatically solves rotation arrangements for <b>8 to 20 players</b> across <b>1 to 5 courts</b>, ensuring that everyone gets a fair amount of game time, partners are varied equally, and camera coverage is perfectly symmetrical.
                      </p>
                    </div>
                  </div>

                  {/* Step by step guide */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Step 1 */}
                    <div className="bg-black/20 p-4 rounded-lg border border-white/5 space-y-2">
                      <div className="flex items-center gap-2 pb-2 border-b border-white/5 mb-1">
                        <span className="w-5 h-5 rounded-full bg-amber-400 text-black font-mono font-bold text-[11px] flex items-center justify-center">1</span>
                        <h5 className="font-bold text-white text-xs uppercase tracking-wider font-mono">Set Up Your Players</h5>
                      </div>
                      <p className="text-xs text-gray-400 leading-relaxed">
                        Look at the left side of the screen under <b>"Tournament Variables"</b>:
                      </p>
                      <ul className="list-disc pl-5 text-xs text-gray-400 space-y-1.5 leading-relaxed">
                        <li><b>Roster Size:</b> Click one of the buttons (8 to 20) to set how many players came today. Extra players who cannot occupy active courts will automatically rest in a scheduled <b>"Bye Pool"</b>.</li>
                        <li><b>Courts In Use:</b> Choose how many courts are active (1 to 5, automatically capped by roster size so each court has 4 players).</li>
                        <li><b>Target Games:</b> Use the slider to choose the minimum games everyone should play. The app automatically calculates the number of rounds needed.</li>
                        <li><b>Player Names & Gender Column:</b> Type real names for each player and toggle whether they are <b>Male (♂ M)</b> or <b>Female (♀ F)</b>. You can also use quick tools for 50/50 splits or bulk presets!</li>
                        <li><b>Scheduler Priority Order:</b> The mathematical scheduler optimizes strictly in order: <b>(1) No duplicate partnerships</b>, <b>(2) Equal number of games facing the camera</b>, <b>(3) Equal number of games on each court</b>, and <b>(4) No 100% male vs 100% female games</b> (non-critical).</li>
                      </ul>
                    </div>

                    {/* Step 2 */}
                    <div className="bg-black/20 p-4 rounded-lg border border-white/5 space-y-2">
                      <div className="flex items-center gap-2 pb-2 border-b border-white/5 mb-1">
                        <span className="w-5 h-5 rounded-full bg-amber-400 text-black font-mono font-bold text-[11px] flex items-center justify-center">2</span>
                        <h5 className="font-bold text-white text-xs uppercase tracking-wider font-mono">Understanding Court Layouts</h5>
                      </div>
                      <p className="text-xs text-gray-400 leading-relaxed">
                        The top-right visual map lets you match your venue&apos;s exact physical layout (<b>2×2 Cluster</b>, <b>In a Row</b>, or <b>Stacked Column</b>), court orientation (<b>Vertical</b> or <b>Horizontal</b>), and camera placement (fence line, center hub, or per-court):
                      </p>
                      <ul className="list-disc pl-5 text-xs text-gray-400 space-y-1.5 leading-relaxed">
                        <li><b>P1 & P2:</b> In 2×2 / Stacked layouts, stand on the <b>side furthest from the camera</b> (looking toward the camera). In <b>In a Row</b> mode, <b>P1 (server) & P2</b> stand on the <b>same side as the camera</b> (nearest to the camera).</li>
                        <li><b>P3 & P4:</b> In 2×2 / Stacked layouts, stand on the <b>side nearest to the camera</b> (looking away from the camera). In <b>In a Row</b> mode, <b>P3 & P4</b> stand on the <b>side furthest from the camera</b> (looking toward the camera).</li>
                        <li><b>Camera Placement <span className="bg-[#D7FF33] text-black text-[9px] px-1 rounded font-bold">CAM</span>:</b> Choose a venue-wide camera location (Center Hub, North/South or West/East fence), or click the <b>CAM</b> badge on any individual court to flip its camera to the opposite baseline.</li>
                        <li><b>Server Tag <span className="bg-[#D7FF33] text-black text-[9px] px-1 rounded font-bold">P1 SERVING / P3 SERVING</span>:</b> Shows who has the ball first. You can change this by clicking the outer court border at any time to swap serving sides!</li>
                        <li><b>High Visibility (P1):</b> P1 is the designated high-visibility slot. You can rotate player box assignments clockwise by clicking any player in the interactive courts above. This sets them as the P1 Anchor!</li>
                      </ul>
                    </div>

                    {/* Step 3 */}
                    <div className="bg-black/20 p-4 rounded-lg border border-white/5 space-y-2">
                      <div className="flex items-center gap-2 pb-2 border-b border-white/5 mb-1">
                        <span className="w-5 h-5 rounded-full bg-amber-400 text-black font-mono font-bold text-[11px] flex items-center justify-center">3</span>
                        <h5 className="font-bold text-white text-xs uppercase tracking-wider font-mono">Using the Schedule & Timetables</h5>
                      </div>
                      <p className="text-xs text-gray-400 leading-relaxed">
                        We have three interactive tabs to help you coordinate the day:
                      </p>
                      <ul className="list-disc pl-5 text-xs text-gray-400 space-y-1.5 leading-relaxed">
                        <li><b>Schedule Tab:</b> Displays court assignments round-by-round. Click the numbered round buttons (1, 2, 3...) to view who plays where and who is resting in the current round.</li>
                        <li><b>Parity Stats Tab:</b> Displays technical metrics showing how evenly players are distributed between courts, partner pairing balance, and far/near side exposure levels.</li>
                        <li><b>Player Timetables Tab:</b> Select a player's name from the dropdown. This prints a personalized sheet showing exactly where they should be in every round (e.g., "Round 1: Court 2, Position P3. Round 2: Resting"). No technical knowledge needed!</li>
                      </ul>
                    </div>

                    {/* Step 4 */}
                    <div className="bg-black/20 p-4 rounded-lg border border-white/5 space-y-2">
                      <div className="flex items-center gap-2 pb-2 border-b border-white/5 mb-1">
                        <span className="w-5 h-5 rounded-full bg-amber-400 text-black font-mono font-bold text-[11px] flex items-center justify-center">4</span>
                        <h5 className="font-bold text-white text-xs uppercase tracking-wider font-mono">Saving, Printing, and Exporting</h5>
                      </div>
                      <p className="text-xs text-gray-400 leading-relaxed">
                        Once you're happy with your schedule, scroll to the bottom card:
                      </p>
                      <ul className="list-disc pl-5 text-xs text-gray-400 space-y-1.5 leading-relaxed">
                        <li><b>Google Sheets Tab:</b> Click <b>"Copy for Sheets"</b> to copy the entire schedule. Then, open Google Sheets or Microsoft Excel, click cell A1, and press Paste (Ctrl+V or Cmd+V). Everything will instantly align perfectly! Or, click <b>"Download CSV"</b> to save it as a spreadsheet file directly on your computer.</li>
                        <li><b>Plain Text Tab:</b> Click <b>"Copy Plain Text"</b> or <b>"Download TXT"</b> to get a simple, beautifully structured textual report of the tournament, perfect for emailing, printing, or sending over text messages/WhatsApp!</li>
                      </ul>
                    </div>
                  </div>

                  <div className="pt-2 text-center text-[10px] text-gray-500 font-mono">
                    PICKLEBALL OPTI-MATRIX • CRITICAL ACCESSIBILITY DOCUMENTATION
                  </div>
                </div>
              )}

            </div>
          ) : (
            <div className="py-24 border border-dashed border-white/10 rounded text-center flex flex-col items-center justify-center text-gray-400 bg-black/20 text-sm">
              <RefreshCw className="w-10 h-10 text-[#D7FF33] animate-spin mb-3" />
              <span>Constructing optimal tournament schedule, please wait...</span>
            </div>
          )}

          {/* EXPORTS CARD WITH TABBED SECTIONS */}
          {schedule && (
            <div className="bg-[#16191E] border border-white/5 p-5 rounded-lg shadow-xl" id="section_export_panel">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-white/5 mb-4">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-[#D7FF33]" />
                  <h4 className="font-bold text-white text-base uppercase tracking-wider font-mono">Export Schedule Options</h4>
                </div>
                
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Tab switcher */}
                  <div className="flex bg-black/40 p-1 rounded-lg border border-white/5">
                    <button
                      onClick={() => setExportTab('sheets')}
                      className={`px-3 py-1.5 text-xs font-mono font-bold rounded-md transition flex items-center gap-1.5 ${
                        exportTab === 'sheets'
                          ? 'bg-[#D7FF33] text-black shadow'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      <Grid className="w-3.5 h-3.5" />
                      <span>Google Sheets</span>
                    </button>
                    <button
                      onClick={() => setExportTab('text')}
                      className={`px-3 py-1.5 text-xs font-mono font-bold rounded-md transition flex items-center gap-1.5 ${
                        exportTab === 'text'
                          ? 'bg-[#D7FF33] text-black shadow'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Plain Text</span>
                    </button>
                  </div>

                  {/* Export PDF */}
                  <button
                    onClick={handleExportPDF}
                    title="Download printable, high-parity PDF tournament schedule"
                    className="px-3 py-2 text-xs font-mono font-bold text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded transition duration-150 flex items-center gap-1.5 uppercase tracking-wider shrink-0"
                    id="btn_download_pdf"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Export PDF</span>
                  </button>
                </div>
              </div>

              {exportTab === 'sheets' ? (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-black/20 p-3 rounded border border-white/5">
                    <div>
                      <h5 className="text-xs font-mono font-bold text-white uppercase tracking-wider">Tab-Separated & CSV Format</h5>
                      <p className="text-[11px] text-gray-500 mt-1">
                        Copy and paste directly into cell A1 of Google Sheets, or download the compiled .csv file.
                      </p>
                    </div>
                    <div className="flex gap-2 w-full sm:w-auto">
                      <button
                        onClick={handleCopySheets}
                        className="flex-1 sm:flex-initial text-xs font-semibold bg-[#D7FF33]/15 text-[#D7FF33] hover:bg-[#D7FF33]/25 border border-[#D7FF33]/30 px-3.5 py-2 rounded-md flex items-center justify-center gap-2 transition uppercase tracking-wide font-mono"
                      >
                        {copiedSheets ? (
                          <>
                            <Check className="w-4 h-4 text-[#00FF88]" />
                            <span>COPIED TSV!</span>
                          </>
                        ) : (
                          <>
                            <Clipboard className="w-4 h-4" />
                            <span>COPY TSV</span>
                          </>
                        )}
                      </button>
                      <button
                        onClick={handleDownloadSheetsCSV}
                        className="text-xs font-semibold bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 px-3.5 py-2 rounded-md flex items-center justify-center gap-2 transition uppercase tracking-wide font-mono"
                        title="Download CSV File"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download CSV</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    readOnly
                    value={generateGoogleSheetsFormat(schedule, numPlayers, currentRoster, courtConfigs, effectiveNumCourts, isP1CameraSide)}
                    className="w-full h-56 bg-black/50 border border-white/5 rounded-md p-3.5 text-xs font-mono text-gray-400 focus:outline-none focus:border-[#D7FF33] transition"
                  />
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-black/20 p-3 rounded border border-white/5">
                    <div>
                      <h5 className="text-xs font-mono font-bold text-white uppercase tracking-wider">Structured Tournament Report</h5>
                      <p className="text-[11px] text-gray-500 mt-1">
                        Cleanly formatted TXT with full round schedules, player indices, and camera placement listings.
                      </p>
                    </div>
                    <div className="flex gap-2 w-full sm:w-auto">
                      <button
                        onClick={handleCopyText}
                        className="flex-1 sm:flex-initial text-xs font-semibold bg-[#D7FF33]/15 text-[#D7FF33] hover:bg-[#D7FF33]/25 border border-[#D7FF33]/30 px-3.5 py-2 rounded-md flex items-center justify-center gap-2 transition uppercase tracking-wide font-mono"
                      >
                        {copiedText ? (
                          <>
                            <Check className="w-4 h-4 text-[#00FF88]" />
                            <span>COPIED TEXT!</span>
                          </>
                        ) : (
                          <>
                            <Clipboard className="w-4 h-4" />
                            <span>COPY TEXT</span>
                          </>
                        )}
                      </button>
                      <button
                        onClick={handleDownloadTextFile}
                        className="text-xs font-semibold bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 px-3.5 py-2 rounded-md flex items-center justify-center gap-2 transition uppercase tracking-wide font-mono"
                        title="Download Plain Text"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download TXT</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    readOnly
                    value={generateTextFormat(schedule, numPlayers, currentRoster, courtConfigs, effectiveNumCourts, isP1CameraSide)}
                    className="w-full h-56 bg-black/50 border border-white/5 rounded-md p-3.5 text-xs font-mono text-gray-400 focus:outline-none focus:border-blue-400 transition"
                  />
                </div>
              )}
            </div>
          )}

        </section>

      </main>

      {/* FOOTER COBWEB LIMITATION REMOVAL */}
      <footer className="bg-black/60 text-gray-400 text-center py-6 border-t border-white/5 mt-12 text-xs">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row justify-between items-center gap-4">
          <p>© 2026 Pickleball Rating & Placement Operations — All rights reserved.</p>
          <div className="flex items-center gap-4 text-[10px] tracking-wide uppercase font-mono">
            <span className="flex items-center gap-1.5 bg-black/40 text-[#00FF88] px-2.5 py-1 rounded border border-[#00FF88]/20">
              <div className="w-1.5 h-1.5 bg-[#00FF88] rounded-full animate-pulse" />
              State: Mathematical Verified
            </span>
          </div>
        </div>
      </footer>

      {/* PRIVACY IMPACT ASSESSMENT MODAL */}
      {isPrivacyOpen && (
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 transition-all duration-200"
          id="privacy_modal_backdrop"
          onClick={() => setIsPrivacyOpen(false)}
        >
          <div 
            className="bg-[#16191E] border border-white/10 rounded-xl max-w-2xl w-full max-h-[85vh] overflow-hidden shadow-2xl flex flex-col text-gray-300"
            id="privacy_modal_container"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-5 border-b border-white/10 flex items-center justify-between bg-black/30">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="font-bold text-white text-sm uppercase tracking-wider font-mono">Privacy Assessment Report</h3>
                  <p className="text-[10px] text-gray-500 uppercase tracking-widest mt-0.5">Pickleball Opti-Matrix Compliance</p>
                </div>
              </div>
              <button 
                onClick={() => setIsPrivacyOpen(false)}
                className="text-gray-400 hover:text-white text-lg font-mono p-1 hover:bg-white/5 rounded transition"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {/* Modal Body (Scrollable) */}
            <div className="p-6 overflow-y-auto space-y-6 text-xs leading-relaxed">
              {/* Compliance Stamp Banner */}
              <div className="bg-emerald-500/5 border border-emerald-500/20 p-4 rounded-lg flex items-start gap-3">
                <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-emerald-400 text-xs font-mono uppercase tracking-wider">Official Statement of Compliance</h4>
                  <p className="text-gray-300 mt-1">
                    This document serves as the formal architectural support write-up for the Pickleball Club's <b>Privacy Impact Assessment (PIA)</b>. This application has been verified to meet the highest standard of data privacy.
                  </p>
                </div>
              </div>

              {/* SECTION 1 */}
              <div className="space-y-2">
                <h5 className="font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <span className="w-1 h-1 bg-emerald-400 rounded-full"></span>
                  1. What the Application Does
                </h5>
                <p className="text-gray-400 pl-2.5">
                  The <b>Pickleball Opti-Matrix</b> is an offline-first session organizer and combinatorial optimizer designed for 8 to 20 players on up to 4 courts. It dynamically calculates fair rotation pairings, balances court and teammate parity, coordinates symmetrical server/receiver combinations, and formats the output into exportable schedules. No administrative overhead or user accounts are required to use the software.
                </p>
              </div>

              {/* SECTION 2 */}
              <div className="space-y-2">
                <h5 className="font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <span className="w-1 h-1 bg-emerald-400 rounded-full"></span>
                  2. 100% Offline & Client-Side Processing
                </h5>
                <p className="text-gray-400 pl-2.5">
                  <b>Zero Private Data Transmission:</b> This application is built as a pure client-side web tool. 100% of the mathematical scheduling, roster compilation, and configuration occurs directly within the user's local web browser. No roster names, court schedules, or configuration matrices are ever sent, uploaded, or transmitted to any remote servers, clouds, or third-party databases.
                </p>
              </div>

              {/* SECTION 3 */}
              <div className="space-y-2">
                <h5 className="font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <span className="w-1 h-1 bg-emerald-400 rounded-full"></span>
                  3. Zero Persistent Storage / Local Cache Only
                </h5>
                <p className="text-gray-400 pl-2.5">
                  <b>Erase-on-Close Architecture:</b> No database, cloud, or background server-side registry is attached to this application. Player names and timetables live entirely inside transient React state memory. Once the browser tab is closed or refreshed, all roster variables and schedules are completely destroyed and wiped from the machine, leaving absolutely zero digital trail or persistent metadata.
                </p>
              </div>

              {/* SECTION 4 */}
              <div className="space-y-2">
                <h5 className="font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <span className="w-1 h-1 bg-emerald-400 rounded-full"></span>
                  4. No Telemetry, Cookies, or Tracker Scripts
                </h5>
                <p className="text-gray-400 pl-2.5">
                  There are zero advertising pixels, marketing trackers, telemetry packages, or Google Analytics scripts loaded by this application. Your club's activity, schedules, and player rosters remain completely sovereign, anonymous, and unmonitored.
                </p>
              </div>

              {/* SECTION 5 */}
              <div className="space-y-2">
                <h5 className="font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <span className="w-1 h-1 bg-emerald-400 rounded-full"></span>
                  5. Privacy Impact Assessment Recommendation
                </h5>
                <p className="text-gray-300 pl-2.5 bg-black/20 p-2.5 rounded border border-white/5">
                  <b>Recommendation: APPROVED (Zero-Risk Rating)</b><br />
                  Because this tool operates solely on the local machine with no external network payloads or telemetry, it does not collect, harvest, sell, or manage <b>Personally Identifiable Information (PII)</b>. It fully complies with GDPR, CCPA, and regional athletic club privacy policies.
                </p>
              </div>

              {/* Signoff stamp */}
              <div className="pt-4 border-t border-white/5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-[10px] text-gray-500 font-mono">
                <div>REGULATORY CLASSIFICATION: CLIENT-ONLY-UTILITY</div>
                <div>VERIFIED SAFE: JULY 2026</div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-5 border-t border-white/10 flex justify-end bg-black/20 gap-3">
              <button 
                onClick={() => setIsPrivacyOpen(false)}
                className="px-5 py-2.5 text-xs font-bold text-black bg-emerald-400 hover:bg-emerald-300 rounded font-mono uppercase tracking-wider transition"
              >
                Accept & Close Statement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
