// Set your AdSense publisher and display unit IDs here. Empty slots stay hidden.
const publisher = ''
const units = {'ad-slot-top':'','ad-slot-mid':''}
if(publisher && Object.values(units).some(Boolean)){
  const script=document.createElement('script')
  script.async=true
  script.crossOrigin='anonymous'
  script.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client='+encodeURIComponent(publisher)
  document.head.append(script)
  for(const [id,unit] of Object.entries(units)){
    if(!unit)continue
    const slot=document.getElementById(id)
    slot.hidden=false
    const ad=document.createElement('ins')
    ad.className='adsbygoogle'
    ad.style.display='block'
    Object.assign(ad.dataset,{adClient:publisher,adSlot:unit,adFormat:'auto',fullWidthResponsive:'true'})
    slot.append('Advertisement',ad)
    ;(window.adsbygoogle=window.adsbygoogle||[]).push({})
  }
}
