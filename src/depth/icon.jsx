import React from 'react'

export function DepthIcon({size=18,...rest}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...rest}>
    <path d="M3 12c-1-2.4 2.5-5 5.4-5.4 2.8-.5 3.8-4 7.5-3.3 4.5.9 6.5 5.7 4.6 8-2.6 3.3-7.9 3.9-11.6 3.2-2.1-.4-4.9-.6-5.9-2.5Z"/>
    <path d="M10.3 10c1.3-1 2.7-3.3 4.5-3.2 2.5.1 3.8 2.6 1.9 3.6-1.7.9-4.7 1.4-6.4-.4ZM3 16c3.5 2.9 13.7 3.5 18-1M4.5 20c3.9 1.9 11.3 2.1 15.4-.6"/>
  </svg>
}
