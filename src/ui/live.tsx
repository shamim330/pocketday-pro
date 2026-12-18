// Live, GPU-driven motion. Everything here runs on the UI thread and stops completely when motion is reduced.
import React, { useEffect } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import type { Theme } from './themes';
const ease = Easing.inOut(Easing.sin);
/** A value that drifts 0 → 1 → 0 forever. Stays at `rest` when motion is off. */
function useWave(on: boolean, ms: number, delay = 0, rest = 0.5) {
  const v = useSharedValue(rest);
  useEffect(() => { v.value = on ? withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: ms, easing: ease }), withTiming(0, { duration: ms, easing: ease })), -1)) : rest; }, [on]);
  return v;
}
function Orb({ color, size, x, y, on, ms, delay, dx, dy, opacity }: { color: string; size: number; x: string; y: string; on: boolean; ms: number; delay: number; dx: number; dy: number; opacity: number }) {
  const w = useWave(on, ms, delay); const id = 'orb' + color.slice(1) + size;
  const st = useAnimatedStyle(() => ({ transform: [{ translateX: (w.value - 0.5) * dx }, { translateY: (w.value - 0.5) * dy }, { scale: 0.9 + w.value * 0.2 }] }));
  return <Animated.View style={[{ position: 'absolute', left: x as any, top: y as any, width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }, st]}><Svg width={size} height={size}><Defs><RadialGradient id={id} cx="50%" cy="50%" r="50%"><Stop offset="0" stopColor={color} stopOpacity={opacity} /><Stop offset="1" stopColor={color} stopOpacity={0} /></RadialGradient></Defs><Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} /></Svg></Animated.View>;
}
/** Floating light behind every screen, with a moving perspective grid for futuristic themes. */
export function LiveBackdrop({ th, on }: { th: Theme; on: boolean }) {
  const k = th.dark ? 1 : 1.6; const grid = useWave(on && !!th.futuristic, 3200, 0, 0);
  const gst = useAnimatedStyle(() => ({ transform: [{ translateY: grid.value * 26 }] }));
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <View style={[StyleSheet.absoluteFill, { backgroundColor: th.bg }]} />
    <Orb color={th.glow[0]} size={520} x="85%" y="8%" on={on} ms={9000} delay={0} dx={70} dy={50} opacity={0.32 * k} />
    <Orb color={th.glow[1]} size={460} x="5%" y="58%" on={on} ms={11000} delay={1500} dx={80} dy={-60} opacity={0.18 * k} />
    {th.dark && <Orb color={th.accent2} size={360} x="70%" y="92%" on={on} ms={13000} delay={800} dx={-60} dy={-40} opacity={0.16} />}
    {th.futuristic && <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 300, overflow: 'hidden', opacity: 0.55 }}>
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: -26, bottom: 0 }, gst]}><Svg width="100%" height="100%" viewBox="0 0 400 326" preserveAspectRatio="none"><Defs><LinearGradient id="gridfade" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={th.accent} stopOpacity={0} /><Stop offset="1" stopColor={th.accent} stopOpacity={0.5} /></LinearGradient></Defs>{Array.from({ length: 12 }, (_, i) => <Line key={'h' + i} x1="0" x2="400" y1={26 + i * i * 2.4} y2={26 + i * i * 2.4} stroke="url(#gridfade)" strokeWidth={1} />)}</Svg></Animated.View>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 400 300" preserveAspectRatio="none">{Array.from({ length: 17 }, (_, i) => <Line key={'v' + i} x1={200 + (i - 8) * 8} y1="0" x2={200 + (i - 8) * 70} y2="300" stroke={th.accent2} strokeOpacity={0.35} strokeWidth={1} />)}</Svg>
    </View>}
  </View>;
}
/** Slow 3D sway plus a light sweep, for hero cards. */
export function Tilt3D({ on, children, style }: { on: boolean; children: React.ReactNode; style?: ViewStyle }) {
  const a = useWave(on, 4200), b = useWave(on, 5600, 900), s = useSharedValue(-1);
  useEffect(() => { s.value = on ? withRepeat(withDelay(2500, withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.quad) })), -1) : -1; }, [on]);
  const st = useAnimatedStyle(() => ({ transform: [{ perspective: 900 }, { rotateX: `${(a.value - 0.5) * 7}deg` }, { rotateY: `${(b.value - 0.5) * 9}deg` }] }));
  const sh = useAnimatedStyle(() => ({ transform: [{ translateX: s.value * 520 }, { rotate: '20deg' }] }));
  return <Animated.View style={[style, st]}>{children}<View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 24, overflow: 'hidden' }]}><Animated.View style={[{ position: 'absolute', top: -80, bottom: -80, left: 120, width: 90, backgroundColor: '#FFFFFF1A' }, sh]} /></View></Animated.View>;
}
/** The PocketDay mark, turning in 3D inside two orbit rings. */
export function Logo3D({ size = 120, on }: { size?: number; on: boolean }) {
  const r = useWave(on, 2600), spin = useSharedValue(0), pulse = useWave(on, 1600, 0, 1);
  useEffect(() => { spin.value = on ? withRepeat(withTiming(1, { duration: 7000, easing: Easing.linear }), -1) : 0; }, [on]);
  const card = useAnimatedStyle(() => ({ transform: [{ perspective: 600 }, { rotateY: `${(r.value - 0.5) * 50}deg` }, { rotateX: `${(r.value - 0.5) * -14}deg` }] }));
  const ring1 = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const ring2 = useAnimatedStyle(() => ({ transform: [{ rotate: `${-spin.value * 360 + 60}deg` }] }));
  const glow = useAnimatedStyle(() => ({ opacity: 0.45 + pulse.value * 0.4, transform: [{ scale: 0.92 + pulse.value * 0.12 }] }));
  const S = size * 1.7;
  return <View style={{ width: S, height: S, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityLabel="PocketDay Pro">
    <Animated.View style={[StyleSheet.absoluteFill, glow]}><Svg width={S} height={S}><Defs><RadialGradient id="lg" cx="50%" cy="50%" r="50%"><Stop offset="0" stopColor="#7B2CFF" stopOpacity={0.75} /><Stop offset="0.55" stopColor="#00F0FF" stopOpacity={0.22} /><Stop offset="1" stopColor="#00F0FF" stopOpacity={0} /></RadialGradient></Defs><Circle cx={S / 2} cy={S / 2} r={S / 2} fill="url(#lg)" /></Svg></Animated.View>
    <Animated.View style={[StyleSheet.absoluteFill, ring1]}><Svg width={S} height={S} viewBox="0 0 100 100"><Ellipse cx="50" cy="50" rx="46" ry="17" fill="none" stroke="#00F0FF" strokeWidth="0.8" strokeOpacity={0.8} strokeDasharray="30 8 4 8" transform="rotate(-20 50 50)" /><Circle cx="91" cy="38" r="1.8" fill="#00F0FF" /></Svg></Animated.View>
    <Animated.View style={[StyleSheet.absoluteFill, ring2]}><Svg width={S} height={S} viewBox="0 0 100 100"><Ellipse cx="50" cy="50" rx="44" ry="13" fill="none" stroke="#B44CFF" strokeWidth="0.7" strokeOpacity={0.8} strokeDasharray="20 10" transform="rotate(25 50 50)" /><Circle cx="10" cy="60" r="1.5" fill="#B44CFF" /></Svg></Animated.View>
    <Animated.View style={card}><LogoMark size={size} /></Animated.View>
  </View>;
}
/** Same artwork as the launcher icon. */
export function LogoMark({ size = 96 }: { size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 108 108"><Defs>
    <LinearGradient id="lbg" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#1B1464" /><Stop offset="0.55" stopColor="#0B1036" /><Stop offset="1" stopColor="#04121F" /></LinearGradient>
    <LinearGradient id="lbody" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#7CF9FF" /><Stop offset="0.5" stopColor="#00C2F0" /><Stop offset="1" stopColor="#5B2BFF" /></LinearGradient>
    <LinearGradient id="lflap" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#B44CFF" /><Stop offset="1" stopColor="#4361EE" /></LinearGradient>
    <LinearGradient id="lshine" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.6} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} /></LinearGradient></Defs>
    <Rect width="108" height="108" rx="28" fill="url(#lbg)" /><Rect x="1" y="1" width="106" height="106" rx="27" fill="none" stroke="#00F0FF" strokeOpacity={0.45} strokeWidth="1.5" />
    <Path d="M30 44 L80 44 L84 82 L34 84 Z" fill="#000" opacity={0.35} transform="translate(3 5)" />
    <Path d="M28 40a8 8 0 0 1 8-8h34a6 6 0 0 1 6 6v4H36z" fill="url(#lflap)" />
    <Rect x="28" y="40" width="52" height="36" rx="8" fill="url(#lbody)" /><Rect x="28" y="40" width="52" height="16" rx="8" fill="url(#lshine)" />
    <Path d="M66 52h16v13H66a6.5 6.5 0 0 1 0-13z" fill="#050816" /><Circle cx="68" cy="58.5" r="3" fill="#C2F735" />
    <Path d="M36 67l8-9 6 5 8-11" stroke="#050816" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <G opacity={0.9}><Circle cx="84" cy="26" r="2" fill="#00F0FF" /><Circle cx="22" cy="84" r="1.6" fill="#B44CFF" /></G>
  </Svg>;
}
