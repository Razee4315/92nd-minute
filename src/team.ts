import {athlete} from './athlete'
import {players} from './play'

// Match kit numbers to generic facial meshes, independently of the route order.
const heads:Record<number,string>={
 20:'m001',21:'m026',18:'m021',10:'m301',3:'m010',4:'m019',9:'m026',5:'m001',8:'m010',23:'m007',1:'m019',
 [-1]:'m021',[-12]:'m300',[-16]:'m026',[-2]:'m010',[-6]:'m007',[-8]:'m019',[-19]:'m001',[-7]:'m301',[-10]:'m021',[-20]:'m026'
}
const tones:Record<string,number>={m007:0x935f49,m300:0xb7896b,m019:0xfff5ee,m026:0xffede4}
export const team=await Promise.all(players.map(p=>athlete(p,heads[p.id],tones[heads[p.id]])))
