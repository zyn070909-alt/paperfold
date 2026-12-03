import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function icon(path: string) {
  return function Icon(props: IconProps) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d={path} />
      </svg>
    )
  }
}

export const PlayIcon = icon('m9 5 11 7-11 7z')
export const PauseIcon = icon('M9 5v14m6-14v14')
export const ReplayIcon = icon('M4 11a8 8 0 1 1 1.6 6M4 5v6h6')
export const SpeedIcon = icon('M4 17a9 9 0 1 1 16 0M12 13l4-4')
export const MicIcon = icon('M9 6a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6')
export const VolumeIcon = icon('M3 9h4l5-4v14l-5-4H3zm13 0a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12')
export const PrinterIcon = icon('M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7zm10-2h.01')
export const ResetViewIcon = icon('M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4m4-4 4-3 4 3-4 3z')
export const DownloadIcon = icon('M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4')
export const UploadIcon = icon('M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4')
export const SparkleIcon = icon('M12 3c1 6 3 8 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-1 8-3 9-9Z')
export const CheckIcon = icon('m5 12 4 4L19 6')
export const ArrowLeftIcon = icon('M20 12H4m7-7-7 7 7 7')
export const ArrowRightIcon = icon('M4 12h16m-7-7 7 7-7 7')
export const TrashIcon = icon('M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14m-8 4v6m4-6v6')
export const HelpIcon = icon('M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01')
export const AlertIcon = icon('m12 3 10 17H2zM12 9v4m0 3h.01')
export const Cube3DIcon = icon('m12 3 8 4.5v9L12 21l-8-4.5v-9zm0 9 8-4.5M12 12 4 7.5m8 4.5v9')
export const ValleyFoldIcon = icon('m3 8 9 9 9-9')
export const MountainFoldIcon = icon('m3 16 9-9 9 9')
export const FoldLogoIcon = icon('m3 5 18 2-5 14L3 17zm0 12L21 7m-5 14-3-9')
export const TurtleIcon = icon('M3 16h17a2 2 0 0 0 0-4h-2M5 16a6.5 6.5 0 0 1 13 0M8 16l-1 3m8-3 1 3M11.5 10v6')
export const MoreIcon = icon('M5 12h.01m7 0h.01m7 0h.01')
export const QuestionCircleIcon = HelpIcon
