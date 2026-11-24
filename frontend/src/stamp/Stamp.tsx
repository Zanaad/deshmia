// Round SVG stamp with seal and crack animations (SPEC §17.2), built in M6
export interface StampProps {
  state: 'idle' | 'sealing' | 'sealed' | 'intact' | 'broken';
  protocolNo: string;
  time: string;
  hash: string;
}

export function Stamp(_props: StampProps) {
  return null;
}
