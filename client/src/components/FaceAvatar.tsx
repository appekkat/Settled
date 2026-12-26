/** Bright member colours that stand out against the emerald header. */
export const MEMBER_COLORS = [
  '#F2C14E',
  '#8FD6B0',
  '#F28B74',
  '#9CC9F5',
  '#D9B8F5',
  '#F7B98A',
  '#F5A5C0',
  '#CDE38F',
];

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

/** Gives each member their own colour, based on join order. */
export function memberColorFor(memberId: string, members: { id: string }[]): string {
  const index = members.findIndex((member) => member.id === memberId);
  const slot = index < 0 ? 0 : index;
  return MEMBER_COLORS[slot % MEMBER_COLORS.length]!;
}

interface FaceAvatarProps {
  color: string;
  size?: AvatarSize;
}

/** A simple face avatar on a solid member colour. Always paired with a name. */
export function FaceAvatar({ color, size = 'md' }: FaceAvatarProps) {
  return (
    <svg
      className={`face-avatar face-avatar-${size}`}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="24" cy="24" r="22" fill={color} stroke="#06281F" strokeWidth="3.5" />
      <circle cx="16.5" cy="21" r="2.8" fill="#06281F" />
      <circle cx="31.5" cy="21" r="2.8" fill="#06281F" />
      <path
        d="M15 28.5 Q24 38.5 33 28.5"
        fill="none"
        stroke="#06281F"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
