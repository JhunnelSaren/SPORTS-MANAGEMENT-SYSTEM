/**
 * API & Data Access layer bridging Python FastAPI endpoints, Supabase Storage,
 * and the built-in in-memory Demo Sandbox when Supabase is not yet connected.
 */

import { getAppConfig } from './config.js';
import { getSupabaseClient } from './auth.js';
import {
  DEMO_PALARO_POINT_SYSTEMS,
  computeDemoTabulation,
  createDemoPalaroSeed,
} from './demo-palaro.js';

// ----------------------------------------------------------------------------
// Pre-seeded Demo Sandbox Data (mirrors database/schema.sql for instant offline/demo testing)
// ----------------------------------------------------------------------------
function createDemoStore() {
  const now = Date.now();
  const isoOffset = (mins) => new Date(now + mins * 60000).toISOString();
  const tournId = 'a0000000-0000-4000-8000-000000000001';
  const palaroSeed = createDemoPalaroSeed(tournId);

  return {
    tournaments: [
      {
        id: tournId,
        name: 'ACLC Palaro 2026 Sports Festival',
        season: '2026',
        start_date: isoOffset(-7 * 1440).slice(0, 10),
        end_date: isoOffset(21 * 1440).slice(0, 10),
        status: 'active',
        description: 'Multi-sport championship with Major, Minor & Swimming point systems.',
      },
    ],
    ...palaroSeed,
    sports: [
      { id: 'b0000000-0000-4000-8000-000000000001', name: 'Basketball', slug: 'basketball', category: 'team_ball_net', participant_type: 'team', scoring_type: 'points', min_players: 5, max_players: 15, divisions: ["Men's", "Women's", 'U18 Boys', 'U18 Girls'], rules_config: { periods: 4, period_label: 'Quarter', overtime_allowed: true, allow_draw: false, win_points: 2, loss_points: 1 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000002', name: '3x3 Basketball', slug: '3x3-basketball', category: 'team_ball_net', participant_type: 'team', scoring_type: 'points', min_players: 3, max_players: 4, divisions: ["Men's", "Women's", 'Mixed'], rules_config: { periods: 1, period_label: 'Regulation', target_score: 21, allow_draw: false, win_points: 2, loss_points: 1 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000003', name: 'Volleyball', slug: 'volleyball', category: 'team_ball_net', participant_type: 'team', scoring_type: 'sets', min_players: 6, max_players: 14, divisions: ["Men's", "Women's", 'Mixed'], rules_config: { best_of_sets: 5, points_per_set: 25, deciding_set_points: 15, win_by: 2, win_points: 3, loss_points: 0 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000004', name: 'Beach Volleyball', slug: 'beach-volleyball', category: 'team_ball_net', participant_type: 'doubles', scoring_type: 'sets', min_players: 2, max_players: 2, divisions: ["Men's", "Women's", 'Mixed'], rules_config: { best_of_sets: 3, points_per_set: 21, deciding_set_points: 15, win_by: 2, win_points: 2, loss_points: 1 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000005', name: 'Football', slug: 'football', category: 'team_ball_net', participant_type: 'team', scoring_type: 'points', min_players: 11, max_players: 22, divisions: ["Men's", "Women's", 'U21'], rules_config: { periods: 2, period_label: 'Half', allow_draw: true, win_points: 3, draw_points: 1, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000006', name: 'Futsal', slug: 'futsal', category: 'team_ball_net', participant_type: 'team', scoring_type: 'points', min_players: 5, max_players: 14, divisions: ["Men's", "Women's", 'Mixed'], rules_config: { periods: 2, period_label: 'Half', allow_draw: true, win_points: 3, draw_points: 1, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000007', name: 'Sepak Takraw', slug: 'sepak-takraw', category: 'team_ball_net', participant_type: 'team', scoring_type: 'sets', min_players: 3, max_players: 5, divisions: ["Men's Regu", "Women's Regu"], rules_config: { best_of_sets: 3, points_per_set: 21, deciding_set_points: 15, win_by: 2, win_points: 3, loss_points: 0 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000008', name: 'Softball', slug: 'softball', category: 'team_ball_net', participant_type: 'team', scoring_type: 'points', min_players: 9, max_players: 18, divisions: ["Women's", "Men's", 'Co-ed'], rules_config: { periods: 7, period_label: 'Inning', allow_draw: false, win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000009', name: 'Baseball', slug: 'baseball', category: 'team_ball_net', participant_type: 'team', scoring_type: 'points', min_players: 9, max_players: 20, divisions: ["Men's", 'U18 Boys'], rules_config: { periods: 9, period_label: 'Inning', allow_draw: false, win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000010', name: 'Badminton', slug: 'badminton', category: 'individual_dual_combat', participant_type: 'doubles', scoring_type: 'sets', min_players: 1, max_players: 2, divisions: ["Men's Singles", "Women's Singles", "Men's Doubles", "Women's Doubles", 'Mixed Doubles'], rules_config: { best_of_sets: 3, points_per_set: 21, cap_points: 30, win_by: 2, win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000011', name: 'Table Tennis', slug: 'table-tennis', category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'sets', min_players: 1, max_players: 2, divisions: ["Men's Singles", "Women's Singles", "Men's Doubles", 'Mixed Doubles'], rules_config: { best_of_sets: 5, points_per_set: 11, win_by: 2, win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000012', name: 'Lawn Tennis', slug: 'lawn-tennis', category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'sets', min_players: 1, max_players: 2, divisions: ["Men's Singles", "Women's Singles", "Men's Doubles", 'Mixed Doubles'], rules_config: { best_of_sets: 3, points_per_set: 6, win_by: 2, tiebreak: true, win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000013', name: 'Arnis', slug: 'arnis', category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'rounds', min_players: 1, max_players: 1, divisions: ["Men's Pinweight", "Women's Pinweight", 'Anyo Individual'], rules_config: { rounds: 3, round_label: 'Round', decisions: ['PTS', 'KO', 'TKO', 'DQ'], win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000014', name: 'Taekwondo', slug: 'taekwondo', category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'rounds', min_players: 1, max_players: 1, divisions: ["Men's Flyweight (-58kg)", "Women's Flyweight (-49kg)", 'Poomsae'], rules_config: { rounds: 3, round_label: 'Round', decisions: ['PTS', 'PTG', 'RSC', 'KO'], win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000015', name: 'Karate', slug: 'karate', category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'rounds', min_players: 1, max_players: 1, divisions: ["Men's Kumite -67kg", "Women's Kumite -55kg", 'Kata'], rules_config: { rounds: 1, round_label: 'Bout', decisions: ['PTS', 'SENSHU', 'HANTEI'], win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000016', name: 'Boxing', slug: 'boxing', category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'rounds', min_players: 1, max_players: 1, divisions: ["Men's Featherweight (57kg)", "Women's Light Flyweight (50kg)"], rules_config: { rounds: 3, round_label: 'Round', decisions: ['UD', 'SD', 'KO', 'TKO'], win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000017', name: 'Track & Field - Sprints', slug: 'track-sprints', category: 'timed_measured_race', participant_type: 'individual', scoring_type: 'time_asc', min_players: 1, max_players: 1, divisions: ["Men's 100m", "Women's 100m", "Men's 200m", "Men's 400m"], rules_config: { unit: 'seconds', lanes: 8, medal_points: [10, 8, 6, 5, 4, 3, 2, 1] }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000018', name: 'Track & Field - Relays', slug: 'track-relays', category: 'timed_measured_race', participant_type: 'team', scoring_type: 'time_asc', min_players: 4, max_players: 6, divisions: ["Men's 4x100m", "Women's 4x100m", 'Mixed 4x400m'], rules_config: { unit: 'seconds', lanes: 8, medal_points: [10, 8, 6, 5, 4, 3, 2, 1] }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000019', name: 'Track & Field - Jumps & Throws', slug: 'track-jumps-throws', category: 'timed_measured_race', participant_type: 'individual', scoring_type: 'distance_desc', min_players: 1, max_players: 1, divisions: ["Men's Long Jump", "Women's Long Jump", "Men's Shot Put", "Women's Javelin"], rules_config: { unit: 'meters', attempts: 3, medal_points: [10, 8, 6, 5, 4, 3, 2, 1] }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000020', name: 'Swimming', slug: 'swimming', category: 'timed_measured_race', participant_type: 'individual', scoring_type: 'time_asc', min_players: 1, max_players: 4, divisions: ["Men's 50m Freestyle", "Women's 50m Freestyle", "Men's 100m Butterfly"], rules_config: { unit: 'seconds', lanes: 8, medal_points: [10, 8, 6, 5, 4, 3, 2, 1] }, event_tier: 'swimming', point_scale: DEMO_PALARO_POINT_SYSTEMS.swimming },
      { id: 'b0000000-0000-4000-8000-000000000021', name: 'Cycling', slug: 'cycling', category: 'timed_measured_race', participant_type: 'individual', scoring_type: 'time_asc', min_players: 1, max_players: 1, divisions: ["Men's Road Race", "Women's Road Race", 'Time Trial'], rules_config: { unit: 'seconds', lanes: 12, medal_points: [10, 8, 6, 5, 4, 3, 2, 1] }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000022', name: 'Chess', slug: 'chess', category: 'mind_judged_esports', participant_type: 'individual', scoring_type: 'match_points', min_players: 1, max_players: 1, divisions: ["Men's Standard", "Women's Standard", 'Rapid Open'], rules_config: { format: 'chess', win_points: 1, draw_points: 0.5, loss_points: 0, allow_draw: true }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000023', name: 'Dancesport', slug: 'dancesport', category: 'mind_judged_esports', participant_type: 'doubles', scoring_type: 'judged_score', min_players: 2, max_players: 2, divisions: ['Adult Standard', 'Adult Latin'], rules_config: { criteria: ['Posture & Hold', 'Musicality', 'Footwork & Technique', 'Floorcraft & Expression'], max_score: 10, medal_points: [10, 8, 6, 5, 4, 3, 2, 1] }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000024', name: 'Cheerleading', slug: 'cheerleading', category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'judged_score', min_players: 8, max_players: 24, divisions: ['Coed Premier', 'All-Girl Elite'], rules_config: { criteria: ['Stunts & Pyramids', 'Tumbling & Jumps', 'Choreography', 'Crowd Appeal & Sync'], max_score: 25, medal_points: [10, 8, 6, 5, 4, 3, 2, 1] }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000025', name: 'Esports - MLBB', slug: 'esports-mlbb', category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'match_points', min_players: 5, max_players: 7, divisions: ['Open Varsity', "Women's Division"], rules_config: { format: 'series_maps', best_of: 3, map_label: 'Game', win_points: 3, loss_points: 0 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000026', name: 'Esports - Valorant', slug: 'esports-valorant', category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'match_points', min_players: 5, max_players: 7, divisions: ['Open Varsity'], rules_config: { format: 'series_maps', best_of: 3, map_label: 'Map', win_points: 3, loss_points: 0 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000027', name: 'Esports - Dota 2', slug: 'esports-dota-2', category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'match_points', min_players: 5, max_players: 7, divisions: ['Open Varsity'], rules_config: { format: 'series_maps', best_of: 3, map_label: 'Game', win_points: 3, loss_points: 0 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000028', name: 'Pickleball', slug: 'pickleball', category: 'individual_dual_combat', participant_type: 'doubles', scoring_type: 'sets', min_players: 1, max_players: 2, divisions: ["Men's", "Women's", 'Mixed'], rules_config: { best_of_sets: 3, points_per_set: 11, win_by: 2, win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000029', name: 'Billiards', slug: 'billiards', category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'sets', min_players: 1, max_players: 2, divisions: ["Men's Single", "Women's Single", "Men's Double", "Women's Double"], rules_config: { best_of_sets: 5, points_per_set: 1, win_by: 1, win_points: 2, loss_points: 0 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
      { id: 'b0000000-0000-4000-8000-000000000030', name: 'Esports - CODM', slug: 'esports-codm', category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'match_points', min_players: 5, max_players: 6, divisions: ['Open Varsity'], rules_config: { format: 'series_maps', best_of: 3, map_label: 'Map', win_points: 3, loss_points: 0 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000031', name: 'Mass Dance & Hiphop', slug: 'mass-dance-hiphop', category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'judged_score', min_players: 6, max_players: 30, divisions: ['Mass Dance', 'HIPHOP', 'Dance 3rd Kind'], rules_config: { criteria: ['Choreography', 'Synchronization', 'Energy & Stage Presence', 'Costume & Theme'], max_score: 25 }, event_tier: 'major', point_scale: DEMO_PALARO_POINT_SYSTEMS.major },
      { id: 'b0000000-0000-4000-8000-000000000032', name: 'Laro ng Lahi & Cultural Events', slug: 'laro-ng-lahi', category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'judged_score', min_players: 1, max_players: 20, divisions: ['Laro ng Lahi', 'Pageant', 'Vocal', 'Parade & Banner'], rules_config: { criteria: ['Performance', 'Teamwork', 'Presentation'], max_score: 10 }, event_tier: 'minor', point_scale: DEMO_PALARO_POINT_SYSTEMS.minor },
    ],
    venues: [
      { id: 'c0000000-0000-4000-8000-000000000001', name: 'Main Arena Court A', venue_type: 'Indoor Hardwood Court', location: 'North Athletic Complex', capacity: 4500, supported_sports: ['Basketball', 'Volleyball', 'Cheerleading'], status: 'available' },
      { id: 'c0000000-0000-4000-8000-000000000002', name: 'Olympic Track & Field Oval', venue_type: 'Outdoor 400m Track', location: 'Central Stadium', capacity: 8000, supported_sports: ['Track & Field - Sprints', 'Track & Field - Relays', 'Track & Field - Jumps & Throws'], status: 'available' },
      { id: 'c0000000-0000-4000-8000-000000000003', name: 'Aquatics Center 50m Pool', venue_type: '8-Lane Olympic Pool', location: 'East Wing Aquatics', capacity: 2200, supported_sports: ['Swimming'], status: 'available' },
      { id: 'c0000000-0000-4000-8000-000000000004', name: 'Combat & Racket Pavilion', venue_type: 'Multi-Mat Indoor Hall', location: 'South Pavilion', capacity: 1800, supported_sports: ['Badminton', 'Taekwondo', 'Boxing', 'Arnis'], status: 'available' },
      { id: 'c0000000-0000-4000-8000-000000000005', name: 'Turf Pitch 1', venue_type: 'FIFA-Grade Turf Field', location: 'West Field Grounds', capacity: 3000, supported_sports: ['Football', 'Futsal', 'Softball'], status: 'available' },
      { id: 'c0000000-0000-4000-8000-000000000006', name: 'Esports & Mind Arena', venue_type: 'Broadcast Stage', location: 'Innovation Hall B2', capacity: 900, supported_sports: ['Chess', 'Esports - MLBB', 'Esports - Valorant'], status: 'available' },
    ],
    teams: [
      { id: 'd0000000-0000-4000-8000-000000000001', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', name: 'Titan Falcons', short_code: 'TF', division: "Men's", status: 'active', roster_count: 5 },
      { id: 'd0000000-0000-4000-8000-000000000002', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', name: 'Apex Spartans', short_code: 'AS', division: "Men's", status: 'active', roster_count: 5 },
      { id: 'd0000000-0000-4000-8000-000000000003', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', name: 'Metro Bulldogs', short_code: 'MB', division: "Men's", status: 'active', roster_count: 5 },
      { id: 'd0000000-0000-4000-8000-000000000004', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', name: 'Coastal Mariners', short_code: 'CM', division: "Men's", status: 'active', roster_count: 5 },
      { id: 'd0000000-0000-4000-8000-000000000005', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000003', name: 'Lady Falcons', short_code: 'LF', division: "Women's", status: 'active', roster_count: 6 },
      { id: 'd0000000-0000-4000-8000-000000000006', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000003', name: 'Valkyrie Spikers', short_code: 'VS', division: "Women's", status: 'active', roster_count: 6 },
      { id: 'd0000000-0000-4000-8000-000000000007', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000010', name: 'Marco Reyes (Shuttle)', short_code: 'MR', division: "Men's Singles", status: 'active', roster_count: 1 },
      { id: 'd0000000-0000-4000-8000-000000000008', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000010', name: 'Liam Tan (Shuttle)', short_code: 'LT', division: "Men's Singles", status: 'active', roster_count: 1 },
      { id: 'd0000000-0000-4000-8000-000000000009', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000022', name: 'Elena Navarro', short_code: 'EN', division: 'Rapid Open', status: 'active', roster_count: 1 },
      { id: 'd0000000-0000-4000-8000-000000000010', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000022', name: 'Daniel Cruz', short_code: 'DC', division: 'Rapid Open', status: 'active', roster_count: 1 },
      { id: 'd0000000-0000-4000-8000-000000000011', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000025', name: 'Cyber Phantoms', short_code: 'CPH', division: 'Open Varsity', status: 'active', roster_count: 5 },
      { id: 'd0000000-0000-4000-8000-000000000012', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000025', name: 'Nova Esports', short_code: 'NVA', division: 'Open Varsity', status: 'active', roster_count: 5 },
    ],
    athletes: [
      { id: 'e0000000-0000-4000-8000-000000000001', full_name: 'Rafael Mendoza', email: 'rafael.mendoza@campus.edu', jersey_number: 7, position: 'Point Guard', primary_sport_id: 'b0000000-0000-4000-8000-000000000001', division: "Men's", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000002', full_name: 'Gabriel Santos', email: 'gabriel.santos@campus.edu', jersey_number: 11, position: 'Shooting Guard', primary_sport_id: 'b0000000-0000-4000-8000-000000000001', division: "Men's", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000003', full_name: 'Jayson Lim', email: 'jayson.lim@campus.edu', jersey_number: 23, position: 'Small Forward', primary_sport_id: 'b0000000-0000-4000-8000-000000000001', division: "Men's", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000004', full_name: 'Carlo Villanueva', email: 'carlo.v@campus.edu', jersey_number: 15, position: 'Power Forward', primary_sport_id: 'b0000000-0000-4000-8000-000000000001', division: "Men's", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000005', full_name: 'Andre Bautista', email: 'andre.b@campus.edu', jersey_number: 34, position: 'Center', primary_sport_id: 'b0000000-0000-4000-8000-000000000001', division: "Men's", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000011', full_name: 'Noah Enriquez', email: 'noah.e@campus.edu', jersey_number: 101, position: 'Sprinter', primary_sport_id: 'b0000000-0000-4000-8000-000000000017', division: "Men's 100m", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000012', full_name: 'Kenji Morales', email: 'kenji.m@campus.edu', jersey_number: 102, position: 'Sprinter', primary_sport_id: 'b0000000-0000-4000-8000-000000000017', division: "Men's 100m", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000013', full_name: 'Ethan Pineda', email: 'ethan.p@campus.edu', jersey_number: 103, position: 'Sprinter', primary_sport_id: 'b0000000-0000-4000-8000-000000000017', division: "Men's 100m", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000014', full_name: 'Lucas Mercado', email: 'lucas.m@campus.edu', jersey_number: 104, position: 'Sprinter', primary_sport_id: 'b0000000-0000-4000-8000-000000000017', division: "Men's 100m", medical_clearance: true, is_eligible: true, photo_url: '' },
      { id: 'e0000000-0000-4000-8000-000000000017', full_name: 'Kyla Soriano', email: 'kyla.s@campus.edu', jersey_number: 4, position: 'Swimmer', primary_sport_id: 'b0000000-0000-4000-8000-000000000020', division: "Women's 50m Freestyle", medical_clearance: false, is_eligible: true, photo_url: '' },
    ],
    team_rosters: [
      { id: 'r1', team_id: 'd0000000-0000-4000-8000-000000000001', athlete_id: 'e0000000-0000-4000-8000-000000000001', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', jersey_number: 7, role_in_team: 'Captain', is_active: true },
      { id: 'r2', team_id: 'd0000000-0000-4000-8000-000000000001', athlete_id: 'e0000000-0000-4000-8000-000000000002', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', jersey_number: 11, role_in_team: 'Starter', is_active: true },
      { id: 'r3', team_id: 'd0000000-0000-4000-8000-000000000001', athlete_id: 'e0000000-0000-4000-8000-000000000003', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', jersey_number: 23, role_in_team: 'Starter', is_active: true },
      { id: 'r4', team_id: 'd0000000-0000-4000-8000-000000000001', athlete_id: 'e0000000-0000-4000-8000-000000000004', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', jersey_number: 15, role_in_team: 'Starter', is_active: true },
      { id: 'r5', team_id: 'd0000000-0000-4000-8000-000000000001', athlete_id: 'e0000000-0000-4000-8000-000000000005', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', jersey_number: 34, role_in_team: 'Starter', is_active: true },
    ],
    matches: [
      { id: 'f0000000-0000-4000-8000-000000000001', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', venue_id: 'c0000000-0000-4000-8000-000000000001', division: "Men's", match_format: 'round_robin', round_number: 1, match_number: 1, bracket_slot: 'RR-1', team_a_id: 'd0000000-0000-4000-8000-000000000001', team_b_id: 'd0000000-0000-4000-8000-000000000002', winner_team_id: 'd0000000-0000-4000-8000-000000000001', is_draw: false, scheduled_start: isoOffset(-2880), scheduled_end: isoOffset(-2790), status: 'completed', score_details: { scoring_type: 'points', team_a_periods: [22, 18, 24, 20], team_b_periods: [19, 20, 17, 21], team_a_total: 84, team_b_total: 77, winner_side: 'team_a' }, participants: [] },
      { id: 'f0000000-0000-4000-8000-000000000002', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', venue_id: 'c0000000-0000-4000-8000-000000000001', division: "Men's", match_format: 'round_robin', round_number: 1, match_number: 2, bracket_slot: 'RR-2', team_a_id: 'd0000000-0000-4000-8000-000000000003', team_b_id: 'd0000000-0000-4000-8000-000000000004', winner_team_id: 'd0000000-0000-4000-8000-000000000003', is_draw: false, scheduled_start: isoOffset(-1440), scheduled_end: isoOffset(-1350), status: 'completed', score_details: { scoring_type: 'points', team_a_periods: [25, 21, 19, 24], team_b_periods: [18, 22, 20, 19], team_a_total: 89, team_b_total: 79, winner_side: 'team_a' }, participants: [] },
      { id: 'f0000000-0000-4000-8000-000000000003', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000001', venue_id: 'c0000000-0000-4000-8000-000000000001', division: "Men's", match_format: 'round_robin', round_number: 2, match_number: 1, bracket_slot: 'RR-3', team_a_id: 'd0000000-0000-4000-8000-000000000001', team_b_id: 'd0000000-0000-4000-8000-000000000003', winner_team_id: null, is_draw: false, scheduled_start: isoOffset(1440), scheduled_end: isoOffset(1530), status: 'scheduled', score_details: {}, participants: [] },
      { id: 'f0000000-0000-4000-8000-000000000004', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000003', venue_id: 'c0000000-0000-4000-8000-000000000001', division: "Women's", match_format: 'head_to_head', round_number: 1, match_number: 1, bracket_slot: 'Match 1', team_a_id: 'd0000000-0000-4000-8000-000000000005', team_b_id: 'd0000000-0000-4000-8000-000000000006', winner_team_id: 'd0000000-0000-4000-8000-000000000005', is_draw: false, scheduled_start: isoOffset(-720), scheduled_end: isoOffset(-600), status: 'completed', score_details: { scoring_type: 'sets', sets: [{ set_number: 1, a: 25, b: 21 }, { set_number: 2, a: 23, b: 25 }, { set_number: 3, a: 25, b: 18 }, { set_number: 4, a: 25, b: 20 }], sets_won_a: 3, sets_won_b: 1, winner_side: 'team_a' }, participants: [] },
      { id: 'f0000000-0000-4000-8000-000000000005', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000010', venue_id: 'c0000000-0000-4000-8000-000000000004', division: "Men's Singles", match_format: 'single_elimination', round_number: 1, match_number: 1, bracket_slot: 'SF-1', team_a_id: 'd0000000-0000-4000-8000-000000000007', team_b_id: 'd0000000-0000-4000-8000-000000000008', winner_team_id: null, is_draw: false, scheduled_start: isoOffset(-20), scheduled_end: isoOffset(40), status: 'live', score_details: { scoring_type: 'sets', sets: [{ set_number: 1, a: 21, b: 17 }, { set_number: 2, a: 14, b: 16 }], sets_won_a: 1, sets_won_b: 0 }, participants: [] },
      { id: 'f0000000-0000-4000-8000-000000000006', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000017', venue_id: 'c0000000-0000-4000-8000-000000000002', division: "Men's 100m", match_format: 'heat_race', round_number: 1, match_number: 1, bracket_slot: 'Heat 1', team_a_id: null, team_b_id: null, winner_team_id: null, is_draw: false, scheduled_start: isoOffset(-360), scheduled_end: isoOffset(-330), status: 'completed', score_details: { scoring_type: 'time_asc', unit: 'seconds', entries: [{ athlete_id: 'e0000000-0000-4000-8000-000000000011', name: 'Noah Enriquez', lane: 3, time_seconds: 10.64, result_display: '10.64s', placement: 1, status: 'finished', points_awarded: 10 }, { athlete_id: 'e0000000-0000-4000-8000-000000000012', name: 'Kenji Morales', lane: 4, time_seconds: 10.78, result_display: '10.78s', placement: 2, status: 'finished', points_awarded: 8 }, { athlete_id: 'e0000000-0000-4000-8000-000000000013', name: 'Ethan Pineda', lane: 5, time_seconds: 10.95, result_display: '10.95s', placement: 3, status: 'finished', points_awarded: 6 }, { athlete_id: 'e0000000-0000-4000-8000-000000000014', name: 'Lucas Mercado', lane: 6, time_seconds: 11.12, result_display: '11.12s', placement: 4, status: 'finished', points_awarded: 5 }] }, participants: [] },
      { id: 'f0000000-0000-4000-8000-000000000007', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000022', venue_id: 'c0000000-0000-4000-8000-000000000006', division: 'Rapid Open', match_format: 'round_robin', round_number: 1, match_number: 1, bracket_slot: 'Board 1', team_a_id: 'd0000000-0000-4000-8000-000000000009', team_b_id: 'd0000000-0000-4000-8000-000000000010', winner_team_id: null, is_draw: true, scheduled_start: isoOffset(-180), scheduled_end: isoOffset(-120), status: 'completed', score_details: { scoring_type: 'match_points', format: 'chess', result: '0.5-0.5', a_points: 0.5, b_points: 0.5, winner_side: 'draw' }, participants: [] },
      { id: 'f0000000-0000-4000-8000-000000000008', tournament_id: 'a0000000-0000-4000-8000-000000000001', sport_id: 'b0000000-0000-4000-8000-000000000025', venue_id: 'c0000000-0000-4000-8000-000000000006', division: 'Open Varsity', match_format: 'single_elimination', round_number: 1, match_number: 1, bracket_slot: 'SF-1', team_a_id: 'd0000000-0000-4000-8000-000000000011', team_b_id: 'd0000000-0000-4000-8000-000000000012', winner_team_id: null, is_draw: false, scheduled_start: isoOffset(2880), scheduled_end: isoOffset(3000), status: 'scheduled', score_details: {}, participants: [] },
    ],
    equipment: [
      { id: 'a1000000-0000-4000-8000-000000000001', name: 'FIBA Official Match Basketballs', sport_id: 'b0000000-0000-4000-8000-000000000001', category: 'Balls', total_quantity: 20, available_quantity: 16, condition: 'new', status: 'available', notes: 'Main Arena Equipment Room A' },
      { id: 'a1000000-0000-4000-8000-000000000002', name: 'Mikasa V200W Volleyballs', sport_id: 'b0000000-0000-4000-8000-000000000003', category: 'Balls', total_quantity: 18, available_quantity: 15, condition: 'good', status: 'available', notes: 'Pressure checked' },
      { id: 'a1000000-0000-4000-8000-000000000003', name: 'Yonex Aerosensa 50 Shuttlecocks', sport_id: 'b0000000-0000-4000-8000-000000000010', category: 'Shuttlecocks', total_quantity: 40, available_quantity: 28, condition: 'new', status: 'available', notes: 'Speed 77' },
      { id: 'a1000000-0000-4000-8000-000000000004', name: 'Electronic Starting Blocks', sport_id: 'b0000000-0000-4000-8000-000000000017', category: 'Track Timing', total_quantity: 8, available_quantity: 8, condition: 'good', status: 'available', notes: 'Photo-finish calibrated' },
      { id: 'a1000000-0000-4000-8000-000000000005', name: 'DGT 3000 Digital Chess Clocks', sport_id: 'b0000000-0000-4000-8000-000000000022', category: 'Timers', total_quantity: 24, available_quantity: 20, condition: 'new', status: 'available', notes: 'FIDE presets' },
    ],
    equipment_logs: [],
    announcements: [
      { id: 'a2000000-0000-4000-8000-000000000001', title: 'Welcome to the 2026 National Collegiate Sports Festival', body: 'All coaches must verify athlete medical clearances and finalized team rosters at least 2 hours prior to their opening match.', priority: 'important', target_role: 'all', is_pinned: true, published_at: isoOffset(-600) },
      { id: 'a2000000-0000-4000-8000-000000000002', title: 'Scorekeeper Briefing: Dynamic Scoring Live', body: 'Scorekeepers can record quarter/set/round breakdowns, track heat lane times, and chess outcomes in Live Scoring.', priority: 'normal', target_role: 'scorekeeper', is_pinned: false, published_at: isoOffset(-240) },
      { id: 'a2000000-0000-4000-8000-000000000003', title: 'Aquatics Medical Clearance Reminder', body: 'Athletes pending medical clearance must submit signed forms before swimming heats begin tomorrow morning.', priority: 'urgent', target_role: 'coach', is_pinned: false, published_at: isoOffset(-90) },
    ],
    profiles: [
      { id: 'demo-coach-001', full_name: 'Coach Demo', email: 'coach@demo.sports.local', role: 'coach' },
    ],
  };
}

let demoStore = null;

function getDemoStore() {
  if (!demoStore) {
    try {
      const saved = sessionStorage.getItem('sms_demo_store');
      demoStore = saved ? JSON.parse(saved) : createDemoStore();
    } catch {
      demoStore = createDemoStore();
    }
  }
  return demoStore;
}

function persistDemoStore() {
  try {
    sessionStorage.setItem('sms_demo_store', JSON.stringify(demoStore));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetDemoStore() {
  demoStore = createDemoStore();
  persistDemoStore();
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// ----------------------------------------------------------------------------
// Core HTTP Wrapper to Python FastAPI Backend
// ----------------------------------------------------------------------------
async function fastApiRequest(path, { method = 'GET', body = null, token = null } = {}) {
  const { API_BASE_URL } = getAppConfig();
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }

  if (!res.ok) {
    const detail = data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : detail?.message || JSON.stringify(detail) || `API Error (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return data;
}

// ----------------------------------------------------------------------------
// Demo Sandbox Local Business Logic (mirrors FastAPI when running without DB)
// ----------------------------------------------------------------------------
function demoCalculateStandings(store, sportId, division) {
  const sport = store.sports.find((s) => s.id === sportId);
  if (!sport) throw new Error('Sport not found');
  const teams = store.teams.filter((t) => t.sport_id === sportId && (!division || t.division === division));
  const matches = store.matches.filter((m) => m.sport_id === sportId && (!division || m.division === division));

  if (['time_asc', 'distance_desc', 'judged_score'].includes(sport.scoring_type)) {
    const board = new Map();
    for (const m of matches) {
      if (m.status !== 'completed') continue;
      for (const e of m.score_details?.entries || []) {
        const key = e.athlete_id || e.team_id || e.name;
        if (!key) continue;
        if (!board.has(key)) {
          board.set(key, { competitor_id: key, name: e.name || key, events_competed: 0, gold: 0, silver: 0, bronze: 0, best_mark: null, best_display: '-', total_points: 0 });
        }
        const row = board.get(key);
        row.events_competed += 1;
        row.total_points += Number(e.points_awarded || 0);
        if (e.placement === 1) row.gold += 1;
        if (e.placement === 2) row.silver += 1;
        if (e.placement === 3) row.bronze += 1;
        const val = e.time_seconds ?? e.distance_meters ?? e.net_score ?? e.result_value;
        if (val != null) {
          const better = row.best_mark === null || (sport.scoring_type === 'time_asc' ? val < row.best_mark : val > row.best_mark);
          if (better) {
            row.best_mark = val;
            row.best_display = e.result_display || String(val);
          }
        }
      }
    }
    const rows = Array.from(board.values()).sort((a, b) => b.gold - a.gold || b.silver - a.silver || b.total_points - a.total_points);
    rows.forEach((r, i) => { r.rank = i + 1; });
    return { mode: 'leaderboard', scoring_type: sport.scoring_type, sport_name: sport.name, rows };
  }

  const rules = sport.rules_config || {};
  const winPts = rules.format === 'chess' ? 1 : (rules.win_points ?? 2);
  const drawPts = rules.format === 'chess' ? 0.5 : (rules.draw_points ?? 1);
  const lossPts = rules.loss_points ?? 0;

  const map = new Map();
  for (const t of teams) {
    map.set(t.id, { team_id: t.id, team_name: t.name, short_code: t.short_code, division: t.division, played: 0, wins: 0, draws: 0, losses: 0, points_for: 0, points_against: 0, diff: 0, standings_points: 0 });
  }
  for (const m of matches) {
    if (m.status !== 'completed' || m.score_details?.bye) continue;
    const a = map.get(m.team_a_id);
    const b = map.get(m.team_b_id);
    if (!a || !b) continue;
    const sd = m.score_details || {};
    const pfA = sd.team_a_total ?? sd.sets_won_a ?? sd.total_a ?? sd.a_maps_won ?? sd.a_points ?? 0;
    const pfB = sd.team_b_total ?? sd.sets_won_b ?? sd.total_b ?? sd.b_maps_won ?? sd.b_points ?? 0;
    a.played += 1; b.played += 1;
    a.points_for += pfA; a.points_against += pfB;
    b.points_for += pfB; b.points_against += pfA;
    if (m.is_draw) {
      a.draws += 1; b.draws += 1; a.standings_points += drawPts; b.standings_points += drawPts;
    } else if (m.winner_team_id === a.team_id) {
      a.wins += 1; b.losses += 1; a.standings_points += winPts; b.standings_points += lossPts;
    } else if (m.winner_team_id === b.team_id) {
      b.wins += 1; a.losses += 1; b.standings_points += winPts; a.standings_points += lossPts;
    }
  }
  const rows = Array.from(map.values()).map((r) => ({ ...r, diff: Number((r.points_for - r.points_against).toFixed(2)) }));
  rows.sort((a, b) => b.standings_points - a.standings_points || b.diff - a.diff || b.points_for - a.points_for);
  rows.forEach((r, i) => { r.rank = i + 1; });
  return { mode: 'standings', scoring_type: sport.scoring_type, sport_name: sport.name, rows };
}

function demoCheckConflicts(store, { venue_id, scheduled_start, scheduled_end, team_ids = [], exclude_match_id = null }) {
  const s = new Date(scheduled_start).getTime();
  const e = new Date(scheduled_end).getTime();
  if (e <= s) throw new Error('End time must be after start time.');
  const conflicts = [];
  for (const m of store.matches) {
    if (m.id === exclude_match_id || m.status === 'cancelled' || m.status === 'postponed') continue;
    const ms = new Date(m.scheduled_start).getTime();
    const me = new Date(m.scheduled_end).getTime();
    if (!(ms < e && me > s)) continue;
    const reasons = [];
    if (venue_id && m.venue_id === venue_id) reasons.push('venue_double_booking');
    const overlap = team_ids.filter((tid) => tid && (m.team_a_id === tid || m.team_b_id === tid));
    if (overlap.length) reasons.push('team_double_booking');
    if (reasons.length) conflicts.push({ conflicting_match_id: m.id, reasons, scheduled_start: m.scheduled_start });
  }
  return conflicts;
}

// ----------------------------------------------------------------------------
// Unified Public API Surface
// ----------------------------------------------------------------------------
export function createApiClient(authContext) {
  const isDemo = Boolean(authContext?.isDemo);
  const token = authContext?.accessToken || null;

  return {
    async checkHealth() {
      if (isDemo) return { status: 'demo', supabase_configured: false };
      return fastApiRequest('/api/health');
    },

    async getTournaments() {
      if (isDemo) return getDemoStore().tournaments;
      return fastApiRequest('/api/tournaments', { token });
    },

    async getSports() {
      if (isDemo) return getDemoStore().sports;
      return fastApiRequest('/api/sports', { token });
    },

    async createSport(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const tier = payload.event_tier || 'minor';
        const preset = DEMO_PALARO_POINT_SYSTEMS[tier] || DEMO_PALARO_POINT_SYSTEMS.minor;
        const created = {
          id: uid(),
          slug: payload.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          is_active: true,
          event_tier: tier,
          point_scale: payload.point_scale || {
            champion: preset.champion,
            first: preset.first,
            second: preset.second,
            third: preset.third,
          },
          ...payload,
        };
        store.sports.push(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/sports', { method: 'POST', body: payload, token });
    },

    async getAthletes() {
      if (isDemo) return getDemoStore().athletes;
      return fastApiRequest('/api/athletes', { token });
    },

    async createAthlete(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const created = { id: uid(), ...payload };
        store.athletes.push(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/athletes', { method: 'POST', body: payload, token });
    },

    async updateAthlete(id, payload) {
      if (isDemo) {
        const store = getDemoStore();
        const item = store.athletes.find((a) => a.id === id);
        if (!item) throw new Error('Athlete not found');
        Object.assign(item, payload);
        persistDemoStore();
        return item;
      }
      return fastApiRequest(`/api/athletes/${id}`, { method: 'PATCH', body: payload, token });
    },

    async deleteAthlete(id) {
      if (isDemo) {
        const store = getDemoStore();
        store.athletes = store.athletes.filter((a) => a.id !== id);
        persistDemoStore();
        return null;
      }
      return fastApiRequest(`/api/athletes/${id}`, { method: 'DELETE', token });
    },

    async getProfiles(role = null) {
      if (isDemo) return getDemoStore().profiles;
      const qs = role ? `?role=${encodeURIComponent(role)}` : '';
      return fastApiRequest(`/api/profiles${qs}`, { token });
    },

    async getTeams() {
      if (isDemo) return getDemoStore().teams;
      return fastApiRequest('/api/teams', { token });
    },

    async createTeam(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const sport = store.sports.find((s) => s.id === payload.sport_id);
        const ids = payload.athlete_ids || [];
        if (ids.length > sport.max_players) throw new Error(`Maximum ${sport.max_players} players allowed.`);
        const status = ids.length < sport.min_players && sport.min_players > 1 ? 'pending' : 'active';
        const created = { id: uid(), ...payload, status, roster_count: ids.length, short_code: (payload.short_code || payload.name.slice(0, 3)).toUpperCase() };
        store.teams.push(created);
        ids.forEach((aid) => store.team_rosters.push({ id: uid(), team_id: created.id, athlete_id: aid, tournament_id: payload.tournament_id, sport_id: payload.sport_id, is_active: true }));
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/teams', { method: 'POST', body: payload, token });
    },

    async getTeamRoster(teamId) {
      if (isDemo) {
        const store = getDemoStore();
        const team = store.teams.find((t) => t.id === teamId);
        const sport = store.sports.find((s) => s.id === team.sport_id);
        const members = store.team_rosters.filter((r) => r.team_id === teamId && r.is_active).map((r) => ({ ...r, athlete: store.athletes.find((a) => a.id === r.athlete_id) || {} }));
        return { team, sport, min_players: sport.min_players, max_players: sport.max_players, roster_count: members.length, roster_ready: members.length >= sport.min_players, members };
      }
      return fastApiRequest(`/api/teams/${teamId}/roster`, { token });
    },

    async addRosterMember(teamId, payload) {
      if (isDemo) {
        const store = getDemoStore();
        const team = store.teams.find((t) => t.id === teamId);
        const sport = store.sports.find((s) => s.id === team.sport_id);
        const current = store.team_rosters.filter((r) => r.team_id === teamId && r.is_active);
        if (current.length >= sport.max_players) throw new Error(`Roster full (max ${sport.max_players} for ${sport.name}).`);
        const dup = store.team_rosters.find((r) => r.tournament_id === team.tournament_id && r.sport_id === team.sport_id && r.athlete_id === payload.athlete_id && r.is_active);
        if (dup) throw new Error('Athlete is already actively registered on another team in this tournament & sport.');
        const member = { id: uid(), team_id: teamId, tournament_id: team.tournament_id, sport_id: team.sport_id, is_active: true, ...payload };
        store.team_rosters.push(member);
        team.roster_count = current.length + 1;
        if (team.roster_count >= sport.min_players) team.status = 'active';
        persistDemoStore();
        return { member, team };
      }
      return fastApiRequest(`/api/teams/${teamId}/roster`, { method: 'POST', body: payload, token });
    },

    async removeRosterMember(teamId, athleteId) {
      if (isDemo) {
        const store = getDemoStore();
        store.team_rosters = store.team_rosters.filter((r) => !(r.team_id === teamId && r.athlete_id === athleteId));
        const team = store.teams.find((t) => t.id === teamId);
        const sport = store.sports.find((s) => s.id === team.sport_id);
        team.roster_count = store.team_rosters.filter((r) => r.team_id === teamId && r.is_active).length;
        if (team.roster_count < sport.min_players) team.status = 'pending';
        persistDemoStore();
        return { removed: true, team };
      }
      return fastApiRequest(`/api/teams/${teamId}/roster/${athleteId}`, { method: 'DELETE', token });
    },

    async getVenues() {
      if (isDemo) return getDemoStore().venues;
      return fastApiRequest('/api/venues', { token });
    },

    async createVenue(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const created = { id: uid(), ...payload };
        store.venues.push(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/venues', { method: 'POST', body: payload, token });
    },

    async updateVenue(id, payload) {
      if (isDemo) {
        const store = getDemoStore();
        const v = store.venues.find((x) => x.id === id);
        if (v) Object.assign(v, payload);
        persistDemoStore();
        return v;
      }
      return fastApiRequest(`/api/venues/${id}`, { method: 'PATCH', body: payload, token });
    },

    async getMatches() {
      if (isDemo) return getDemoStore().matches;
      return fastApiRequest('/api/matches', { token });
    },

    async checkConflicts(payload) {
      if (isDemo) {
        const conflicts = demoCheckConflicts(getDemoStore(), payload);
        return { has_conflicts: conflicts.length > 0, conflicts };
      }
      return fastApiRequest('/api/matches/check-conflicts', { method: 'POST', body: payload, token });
    },

    async createMatch(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const teamIds = [payload.team_a_id, payload.team_b_id].filter(Boolean);
        const conflicts = demoCheckConflicts(store, { venue_id: payload.venue_id, scheduled_start: payload.scheduled_start, scheduled_end: payload.scheduled_end, team_ids: teamIds });
        if (conflicts.length) throw new Error('Schedule conflict detected: venue or team is already booked.');
        const created = { id: uid(), status: 'scheduled', score_details: {}, participants: payload.participants || [], ...payload };
        store.matches.push(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/matches', { method: 'POST', body: payload, token });
    },

    async generateRoundRobin(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const teams = [...payload.team_ids];
        if (teams.length % 2 === 1) teams.push(null);
        let cursor = new Date(payload.start_time).getTime();
        const durMs = payload.match_duration_minutes * 60000;
        const stepMs = (payload.match_duration_minutes + payload.buffer_minutes) * 60000;
        const created = [];
        for (let r = 1; r < teams.length; r++) {
          for (let i = 0; i < teams.length / 2; i++) {
            const a = teams[i];
            const b = teams[teams.length - 1 - i];
            if (a && b) {
              const row = { id: uid(), tournament_id: payload.tournament_id, sport_id: payload.sport_id, venue_id: payload.venue_ids[i % payload.venue_ids.length], division: payload.division, match_format: 'round_robin', round_number: r, match_number: i + 1, bracket_slot: `R${r}-M${i + 1}`, team_a_id: a, team_b_id: b, scheduled_start: new Date(cursor).toISOString(), scheduled_end: new Date(cursor + durMs).toISOString(), status: 'scheduled', score_details: {}, participants: [] };
              store.matches.push(row);
              created.push(row);
            }
          }
          teams.splice(1, 0, teams.pop());
          cursor += stepMs;
        }
        persistDemoStore();
        return { created_count: created.length, matches: created };
      }
      return fastApiRequest('/api/matches/generate/round-robin', { method: 'POST', body: payload, token });
    },

    async generateElimination(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const tIds = [...payload.team_ids];
        const size = 2 ** Math.ceil(Math.log2(tIds.length));
        const rounds = Math.log2(size);
        let cursor = new Date(payload.start_time).getTime();
        const durMs = payload.match_duration_minutes * 60000;
        const created = [];
        let prevRoundIds = [];
        const roundIds = [];
        for (let r = 1; r <= rounds; r++) {
          const count = size / 2 ** r;
          const ids = Array.from({ length: count }, () => uid());
          roundIds.push(ids);
        }
        for (let r = 0; r < rounds; r++) {
          const count = roundIds[r].length;
          const label = r === rounds - 1 ? 'FINAL' : r === rounds - 2 ? 'SF' : `R${r + 1}`;
          for (let i = 0; i < count; i++) {
            const nextId = r + 1 < rounds ? roundIds[r + 1][Math.floor(i / 2)] : null;
            const nextSlot = nextId ? (i % 2 === 0 ? 'team_a' : 'team_b') : null;
            const row = { id: roundIds[r][i], tournament_id: payload.tournament_id, sport_id: payload.sport_id, venue_id: payload.venue_ids[i % payload.venue_ids.length], division: payload.division, match_format: 'single_elimination', round_number: r + 1, match_number: i + 1, bracket_slot: count === 1 ? label : `${label}-${i + 1}`, next_match_id: nextId, next_match_slot: nextSlot, team_a_id: r === 0 ? (tIds[i * 2] || null) : null, team_b_id: r === 0 ? (tIds[i * 2 + 1] || null) : null, winner_team_id: null, scheduled_start: new Date(cursor + i * durMs).toISOString(), scheduled_end: new Date(cursor + (i + 1) * durMs).toISOString(), status: 'scheduled', score_details: {}, participants: [] };
            if (r === 0 && row.team_a_id && !row.team_b_id) {
              row.winner_team_id = row.team_a_id;
              row.status = 'completed';
              row.score_details = { bye: true };
            }
            created.push(row);
          }
          cursor += (count + 1) * durMs;
        }
        for (const m of created) {
          if (m.status === 'completed' && m.winner_team_id && m.next_match_id) {
            const nxt = created.find((x) => x.id === m.next_match_id);
            if (nxt) nxt[`${m.next_match_slot}_id`] = m.winner_team_id;
          }
          store.matches.push(m);
        }
        persistDemoStore();
        return { created_count: created.length, matches: created };
      }
      return fastApiRequest('/api/matches/generate/single-elimination', { method: 'POST', body: payload, token });
    },

    async generateHeats(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const entrants = [...(payload.athlete_ids || []).map((a) => ({ athlete_id: a, team_id: null })), ...(payload.team_ids || []).map((t) => ({ athlete_id: null, team_id: t }))];
        const perHeat = payload.lanes_per_heat || 8;
        const numHeats = Math.ceil(entrants.length / perHeat);
        let cursor = new Date(payload.start_time).getTime();
        const durMs = payload.heat_duration_minutes * 60000;
        const created = [];
        for (let h = 0; h < numHeats; h++) {
          const slice = entrants.slice(h * perHeat, (h + 1) * perHeat);
          const mId = uid();
          const parts = slice.map((e, idx) => ({ id: uid(), match_id: mId, ...e, lane_or_order: idx + 1, status: 'registered' }));
          const m = { id: mId, tournament_id: payload.tournament_id, sport_id: payload.sport_id, venue_id: payload.venue_id, division: payload.division, match_format: 'heat_race', round_number: 1, match_number: h + 1, bracket_slot: `Heat ${h + 1}`, scheduled_start: new Date(cursor).toISOString(), scheduled_end: new Date(cursor + durMs).toISOString(), status: 'scheduled', score_details: { entries: [] }, participants: parts };
          store.matches.push(m);
          created.push(m);
          cursor += durMs + payload.buffer_minutes * 60000;
        }
        persistDemoStore();
        return { created_heats: created.length, matches: created };
      }
      return fastApiRequest('/api/matches/generate/heats', { method: 'POST', body: payload, token });
    },

    async submitScore(matchId, { finalize, payload }) {
      if (isDemo) {
        const store = getDemoStore();
        const match = store.matches.find((m) => m.id === matchId);
        const sport = store.sports.find((s) => s.id === match.sport_id);
        let winnerSide = null;
        let isDraw = false;
        const sd = { ...payload, scoring_type: sport.scoring_type };
        if (sport.scoring_type === 'points') {
          sd.team_a_total = (payload.team_a_periods || []).reduce((a, b) => a + Number(b), 0) || Number(payload.team_a_total || 0);
          sd.team_b_total = (payload.team_b_periods || []).reduce((a, b) => a + Number(b), 0) || Number(payload.team_b_total || 0);
          if (finalize) {
            if (sd.team_a_total > sd.team_b_total) winnerSide = 'team_a';
            else if (sd.team_b_total > sd.team_a_total) winnerSide = 'team_b';
            else if (sport.rules_config?.allow_draw) { winnerSide = 'draw'; isDraw = true; }
            else throw new Error('Draws are not permitted. Record overtime points.');
          }
        } else if (sport.scoring_type === 'sets') {
          const sets = payload.sets || [];
          sd.sets_won_a = sets.filter((s) => Number(s.a) > Number(s.b)).length;
          sd.sets_won_b = sets.filter((s) => Number(s.b) > Number(s.a)).length;
          if (finalize) winnerSide = sd.sets_won_a > sd.sets_won_b ? 'team_a' : 'team_b';
        } else if (sport.scoring_type === 'rounds') {
          const rnds = payload.rounds || [];
          sd.total_a = rnds.reduce((a, r) => a + Number(r.a), 0);
          sd.total_b = rnds.reduce((a, r) => a + Number(r.b), 0);
          if (finalize) winnerSide = payload.winner_side || (sd.total_a >= sd.total_b ? 'team_a' : 'team_b');
        } else if (sport.scoring_type === 'match_points') {
          if (payload.result) {
            if (payload.result === '1-0') { sd.a_points = 1; sd.b_points = 0; winnerSide = 'team_a'; }
            else if (payload.result === '0-1') { sd.a_points = 0; sd.b_points = 1; winnerSide = 'team_b'; }
            else { sd.a_points = 0.5; sd.b_points = 0.5; winnerSide = 'draw'; isDraw = true; }
          } else if (reportType === 'tabulation') {
          filename = 'palaro-overall-tabulation.csv';
          const tab = computeDemoTabulation(store);
          const dels = tab.delegations || [];
          const header = ['Category', 'Sports Event', ...dels.map((d) => d.name)].join(',');
          const rows = (tab.events || []).map((ev) => {
            const tierLabel = (DEMO_PALARO_POINT_SYSTEMS[ev.event_tier]?.label || ev.event_tier).toUpperCase();
            return [`"${tierLabel}"`, `"${ev.name}"`, ...dels.map((d) => ev.scores?.[d.id]?.points || '')].join(',');
          });
          const lbMap = Object.fromEntries((tab.leaderboard || []).map((r) => [r.delegation_id, r]));
          rows.push(['SUMMARY', 'TOTAL POINTS', ...dels.map((d) => lbMap[d.id]?.total_points || 0)].join(','));
          rows.push(['SUMMARY', 'OVERALL RANK', ...dels.map((d) => lbMap[d.id]?.rank || '')].join(','));
          csvContent = [header, ...rows].join('\n');
        } else {
            const maps = payload.maps || [];
            sd.a_maps_won = maps.filter((x) => Number(x.a) > Number(x.b)).length;
            sd.b_maps_won = maps.filter((x) => Number(x.b) > Number(x.a)).length;
            if (finalize) winnerSide = sd.a_maps_won > sd.b_maps_won ? 'team_a' : 'team_b';
          }
        } else if (['time_asc', 'distance_desc', 'judged_score'].includes(sport.scoring_type)) {
          const entries = (payload.entries || []).map((e) => {
            const copy = { ...e };
            if (sport.scoring_type === 'time_asc') {
              const sec = Number(e.time_seconds ?? parseFloat(String(e.time_str || '0')));
              copy.time_seconds = sec;
              copy.result_value = sec;
              copy.result_display = e.status === 'finished' ? `${sec.toFixed(2)}s` : String(e.status).toUpperCase();
            } else if (sport.scoring_type === 'distance_desc') {
              const dist = e.attempts?.length ? Math.max(...e.attempts.map((v) => Number(v || 0))) : Number(e.distance_meters || 0);
              copy.distance_meters = dist;
              copy.result_value = dist;
              copy.result_display = e.status === 'finished' ? `${dist.toFixed(2)}m` : String(e.status).toUpperCase();
            } else if (reportType === 'tabulation') {
          filename = 'palaro-overall-tabulation.csv';
          const tab = computeDemoTabulation(store);
          const dels = tab.delegations || [];
          const header = ['Category', 'Sports Event', ...dels.map((d) => d.name)].join(',');
          const rows = (tab.events || []).map((ev) => {
            const tierLabel = (DEMO_PALARO_POINT_SYSTEMS[ev.event_tier]?.label || ev.event_tier).toUpperCase();
            return [`"${tierLabel}"`, `"${ev.name}"`, ...dels.map((d) => ev.scores?.[d.id]?.points || '')].join(',');
          });
          const lbMap = Object.fromEntries((tab.leaderboard || []).map((r) => [r.delegation_id, r]));
          rows.push(['SUMMARY', 'TOTAL POINTS', ...dels.map((d) => lbMap[d.id]?.total_points || 0)].join(','));
          rows.push(['SUMMARY', 'OVERALL RANK', ...dels.map((d) => lbMap[d.id]?.rank || '')].join(','));
          csvContent = [header, ...rows].join('\n');
        } else {
              const net = Math.max(0, Number(e.raw_score || 0) - Number(e.deductions || 0));
              copy.net_score = net;
              copy.result_value = net;
              copy.result_display = `${net.toFixed(2)} pts`;
            }
            return copy;
          });
          const finished = entries.filter((x) => x.status === 'finished' && x.result_value > 0);
          finished.sort((a, b) => (sport.scoring_type === 'time_asc' ? a.result_value - b.result_value : b.result_value - a.result_value));
          const pts = [10, 8, 6, 5, 4, 3, 2, 1];
          finished.forEach((f, idx) => { f.placement = idx + 1; f.points_awarded = pts[idx] || 0; });
          sd.entries = entries;
        }
        match.score_details = sd;
        match.status = finalize ? 'completed' : 'live';
        match.is_draw = finalize ? isDraw : false;
        match.winner_team_id = finalize ? (winnerSide === 'team_a' ? match.team_a_id : winnerSide === 'team_b' ? match.team_b_id : null) : null;
        if (finalize && match.winner_team_id && match.next_match_id) {
          const nxt = store.matches.find((x) => x.id === match.next_match_id);
          if (nxt) nxt[`${match.next_match_slot}_id`] = match.winner_team_id;
        }
        persistDemoStore();
        return { match };
      }
      return fastApiRequest(`/api/matches/${matchId}/score`, { method: 'POST', body: { finalize, payload }, token });
    },

    async getStandings(sportId, division = '') {
      if (isDemo) return demoCalculateStandings(getDemoStore(), sportId, division);
      const qs = division ? `?division=${encodeURIComponent(division)}` : '';
      return fastApiRequest(`/api/standings/${sportId}${qs}`, { token });
    },

    async getTabulation(tier = '') {
      if (isDemo) return computeDemoTabulation(getDemoStore(), tier);
      const qs = tier ? `?tier=${encodeURIComponent(tier)}` : '';
      return fastApiRequest(`/api/tabulation${qs}`, { token });
    },

    async createDelegation(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const created = {
          id: uid(),
          tournament_id: store.tournaments[0]?.id,
          display_order: (store.delegations?.length || 0) + 1,
          ...payload,
        };
        store.delegations.push(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/tabulation/delegations', { method: 'POST', body: payload, token });
    },

    async createPalaroEvent(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const tier = payload.event_tier || 'minor';
        const scale = DEMO_PALARO_POINT_SYSTEMS[tier] || DEMO_PALARO_POINT_SYSTEMS.minor;
        const created = {
          id: uid(),
          tournament_id: store.tournaments[0]?.id,
          event_order: (store.palaro_events?.length || 0) + 1,
          status: 'upcoming',
          point_scale: payload.point_scale || {
            champion: scale.champion,
            first: scale.first,
            second: scale.second,
            third: scale.third,
          },
          scores: {},
          ...payload,
        };
        store.palaro_events.push(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/tabulation/events', { method: 'POST', body: payload, token });
    },

    async savePalaroEventScores(eventId, payload) {
      if (isDemo) {
        const store = getDemoStore();
        const ev = store.palaro_events.find((e) => e.id === eventId);
        if (!ev) throw new Error('Event not found.');
        const scale = ev.point_scale || DEMO_PALARO_POINT_SYSTEMS[ev.event_tier] || {};
        ev.scores = ev.scores || {};
        for (const entry of payload.entries || []) {
          const pts = entry.points !== undefined && entry.points !== null
            ? Number(entry.points)
            : Number(scale[entry.placement] || 0);
          ev.scores[entry.delegation_id] = {
            placement: pts > 0 ? entry.placement : null,
            points: pts,
            notes: entry.notes || null,
          };
        }
        ev.status = payload.status || 'completed';
        persistDemoStore();
        return computeDemoTabulation(store);
      }
      return fastApiRequest(`/api/tabulation/events/${eventId}/scores`, { method: 'PUT', body: payload, token });
    },

    async deletePalaroEvent(eventId) {
      if (isDemo) {
        const store = getDemoStore();
        store.palaro_events = (store.palaro_events || []).filter((e) => e.id !== eventId);
        persistDemoStore();
        return null;
      }
      return fastApiRequest(`/api/tabulation/events/${eventId}`, { method: 'DELETE', token });
    },

    async getEquipment() {
      if (isDemo) return getDemoStore().equipment;
      return fastApiRequest('/api/equipment', { token });
    },

    async createEquipment(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const created = { id: uid(), status: 'available', available_quantity: payload.total_quantity, ...payload };
        store.equipment.push(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/equipment', { method: 'POST', body: payload, token });
    },

    async checkoutEquipment(id, payload) {
      if (isDemo) {
        const store = getDemoStore();
        const item = store.equipment.find((e) => e.id === id);
        if (payload.quantity > item.available_quantity) throw new Error(`Only ${item.available_quantity} available.`);
        item.available_quantity -= payload.quantity;
        item.status = item.available_quantity > 0 ? 'available' : 'checked_out';
        store.equipment_logs.unshift({ id: uid(), equipment_id: id, action: 'check_out', quantity: payload.quantity, borrower_name: payload.borrower_name || 'Staff', created_at: new Date().toISOString() });
        persistDemoStore();
        return item;
      }
      return fastApiRequest(`/api/equipment/${id}/checkout`, { method: 'POST', body: payload, token });
    },

    async checkinEquipment(id, payload) {
      if (isDemo) {
        const store = getDemoStore();
        const item = store.equipment.find((e) => e.id === id);
        if (item.available_quantity + payload.quantity > item.total_quantity) throw new Error('Exceeds total quantity.');
        item.available_quantity += payload.quantity;
        item.status = 'available';
        store.equipment_logs.unshift({ id: uid(), equipment_id: id, action: 'check_in', quantity: payload.quantity, borrower_name: payload.borrower_name || 'Staff', created_at: new Date().toISOString() });
        persistDemoStore();
        return item;
      }
      return fastApiRequest(`/api/equipment/${id}/checkin`, { method: 'POST', body: payload, token });
    },

    async getEquipmentLogs() {
      if (isDemo) return getDemoStore().equipment_logs;
      return fastApiRequest('/api/equipment/logs', { token });
    },

    async getAnnouncements() {
      if (isDemo) return getDemoStore().announcements;
      return fastApiRequest('/api/announcements', { token });
    },

    async createAnnouncement(payload) {
      if (isDemo) {
        const store = getDemoStore();
        const created = { id: uid(), published_at: new Date().toISOString(), ...payload };
        store.announcements.unshift(created);
        persistDemoStore();
        return created;
      }
      return fastApiRequest('/api/announcements', { method: 'POST', body: payload, token });
    },

    async deleteAnnouncement(id) {
      if (isDemo) {
        const store = getDemoStore();
        store.announcements = store.announcements.filter((a) => a.id !== id);
        persistDemoStore();
        return null;
      }
      return fastApiRequest(`/api/announcements/${id}`, { method: 'DELETE', token });
    },

    async uploadMedia(file, folder = 'athletes') {
      if (isDemo) {
        return URL.createObjectURL(file);
      }
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error('Supabase Storage requires valid Supabase keys.');
      const { STORAGE_BUCKET } = getAppConfig();
      const safeExt = (file.name.split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '');
      const path = `${folder}/${Date.now()}-${Math.random().toString(16).slice(2)}.${safeExt}`;
      const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, { upsert: true });
      if (error) throw error;
      const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
      return data.publicUrl;
    },

    async downloadCsv(reportType, queryParams = {}) {
      if (isDemo) {
        const store = getDemoStore();
        let csvContent = '';
        let filename = `${reportType}.csv`;
        if (reportType === 'standings' && queryParams.sport_id) {
          const st = demoCalculateStandings(store, queryParams.sport_id, queryParams.division || '');
          filename = `${(st.sport_name || 'sport').toLowerCase().replace(/\s+/g, '-')}-standings.csv`;
          csvContent = st.mode === 'leaderboard'
            ? ['Rank,Competitor,Events,Gold,Silver,Bronze,Best Mark,Points', ...st.rows.map((r) => `${r.rank},"${r.name}",${r.events_competed},${r.gold},${r.silver},${r.bronze},"${r.best_display}",${r.total_points}`)].join('\n')
            : ['Rank,Team,Division,Played,Wins,Draws,Losses,PF,PA,Diff,Points', ...st.rows.map((r) => `${r.rank},"${r.team_name}","${r.division}",${r.played},${r.wins},${r.draws},${r.losses},${r.points_for},${r.points_against},${r.diff},${r.standings_points}`)].join('\n');
        } else if (reportType === 'schedule') {
          filename = 'tournament-schedule.csv';
          const sMap = Object.fromEntries(store.sports.map((s) => [s.id, s.name]));
          const tMap = Object.fromEntries(store.teams.map((t) => [t.id, t.name]));
          const vMap = Object.fromEntries(store.venues.map((v) => [v.id, v.name]));
          csvContent = ['Slot,Sport,Division,Team A,Team B,Venue,Start,Status', ...store.matches.map((m) => `"${m.bracket_slot || ''}","${sMap[m.sport_id] || ''}","${m.division}","${tMap[m.team_a_id] || 'Heat'}","${tMap[m.team_b_id] || 'Heat'}","${vMap[m.venue_id] || ''}","${m.scheduled_start}","${m.status}"`)].join('\n');
        } else if (reportType === 'tabulation') {
          filename = 'palaro-overall-tabulation.csv';
          const tab = computeDemoTabulation(store);
          const dels = tab.delegations || [];
          const header = ['Category', 'Sports Event', ...dels.map((d) => d.name)].join(',');
          const rows = (tab.events || []).map((ev) => {
            const tierLabel = (DEMO_PALARO_POINT_SYSTEMS[ev.event_tier]?.label || ev.event_tier).toUpperCase();
            return [`"${tierLabel}"`, `"${ev.name}"`, ...dels.map((d) => ev.scores?.[d.id]?.points || '')].join(',');
          });
          const lbMap = Object.fromEntries((tab.leaderboard || []).map((r) => [r.delegation_id, r]));
          rows.push(['SUMMARY', 'TOTAL POINTS', ...dels.map((d) => lbMap[d.id]?.total_points || 0)].join(','));
          rows.push(['SUMMARY', 'OVERALL RANK', ...dels.map((d) => lbMap[d.id]?.rank || '')].join(','));
          csvContent = [header, ...rows].join('\n');
        } else {
          filename = 'athletes-roster.csv';
          csvContent = ['Full Name,Jersey,Position,Division,Medical Clearance,Eligible', ...store.athletes.map((a) => `"${a.full_name}",${a.jersey_number ?? ''},"${a.position || ''}","${a.division || ''}",${a.medical_clearance},${a.is_eligible}`)].join('\n');
        }
        triggerBrowserDownload(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), filename);
        return;
      }

      const { API_BASE_URL } = getAppConfig();
      const qs = new URLSearchParams();
      Object.entries(queryParams).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/api/reports/${reportType}.csv${suffix}`, { headers });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `Failed to export ${reportType} CSV.`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = /filename="?([^"]+)"?/i.exec(disposition);
      triggerBrowserDownload(blob, match ? match[1] : `${reportType}.csv`);
    },
  };
}

function triggerBrowserDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
