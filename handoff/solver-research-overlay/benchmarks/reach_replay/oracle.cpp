// Independent scalar FP64 river evaluator. All payouts are centered cbb.
// Traversal computes a best response to the fixed opponent at each information set.
// Neither candidate values nor trainer regret tables enter this interface.
#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstdint>
#include <numeric>
#include <vector>

using Mask = std::uint64_t;
using Vec = std::vector<double>;
using Row = std::array<double, 53>;
struct CardPair { int a, b; };
static CardPair cards(Mask m) {
    return {std::countr_zero(m), 63 - std::countl_zero(m)};
}

struct River {
    int h, v, seat;
    const Mask *hero, *opp;
    const int *hr, *vr, *meta, *edges;
    const float *policy[2];
    std::vector<int> order, duplicate;
    std::vector<CardPair> hc, vc;
    std::vector<Row> cumulative;
    Vec prob[2];
    bool direct;

    void prepare() {
        // Rank 0 denotes a hand obstructed by the board.
        order.resize(v);
        std::iota(order.begin(), order.end(), 0);
        std::sort(order.begin(), order.end(), [&](int i, int j){return vr[i] < vr[j];});
        int ranks = std::max(*std::max_element(hr,hr+h), *std::max_element(vr,vr+v));
        cumulative.resize(ranks + 1);
        std::array<int, 52*52> lookup;
        lookup.fill(-1);
        for (int j=0; j<v; ++j) {
            auto [a,b] = cards(opp[j]);
            lookup[52*a+b]=j;
            vc.push_back({a,b});
        }
        for (int i=0; i<h; ++i) {
            auto [a,b] = cards(hero[i]);
            duplicate.push_back(lookup[52*a+b]);
            hc.push_back({a,b});
        }
    }
    void settle(const Vec &reach, int folder, double potHalf, double *out) {
        const double scale = folder == seat ? -potHalf : potHalf;
        if (direct) {
            for (int i=0; i<h; ++i) {
                double z=0;
                if (hr[i]) for (int j=0; j<v; ++j) {
                    if (!vr[j] || hero[i]&opp[j]) continue;
                    z += reach[j] * (folder>=0 ? 1 : (hr[i]>vr[j])-(hr[i]<vr[j]));
                }
                out[i]=scale*z;
            }
            return;
        }
        // Prefixes in ascending rank order. Two card lists intersect only on
        // the identical combo. Its showdown coefficient is zero, but it must
        // be added back exactly once at a fold.
        int pos=0;
        Row sum{};
        for (int r=0; r<int(cumulative.size()); ++r) {
            while (pos<v && vr[order[pos]]==r) {
                int j=order[pos++];
                if (!r) continue;
                auto [a,b]=vc[j];
                double z=reach[j];
                sum[52]+=z; sum[a]+=z; sum[b]+=z;
            }
            cumulative[r]=sum;
        }
        for (int i=0; i<h; ++i) {
            if (!hr[i]) {out[i]=0; continue;}
            auto [a,b]=hc[i];
            auto compatible=[&](const Row &row){return row[52]-row[a]-row[b];};
            double z;
            if (folder>=0) z=compatible(sum)+(duplicate[i]<0?0.:reach[duplicate[i]]);
            else z=compatible(cumulative[hr[i]-1])-(compatible(sum)-compatible(cumulative[hr[i]]));
            out[i]=scale*z;
        }
    }
    // Layout per node: actor (-1 for leaf), number of moves or folder,
    // first child index in edges, and policy offset or twice the payout.
    void visit(int id, const Vec &reach, double *ev, double *br) {
        auto n=meta+4*id;
        const int actor=n[0], k=n[1];
        if (actor==-1) {
            settle(reach,k,n[3]/2.,ev);
            std::copy_n(ev,h,br);
            return;
        }
        Vec e(h), b(h), child(v);
        bool own=actor==seat;
        std::fill_n(ev,h,0.);
        std::fill_n(br,h,own?-1e200:0.);
        int w=own?h:v;
        for (int a=0; a<k; ++a) {
            const double *q=prob[actor].data()+n[3]+a*w;
            if (!own) for (int j=0; j<v; ++j) child[j]=reach[j]*q[j];
            visit(edges[n[2]+a], own?reach:child, e.data(),b.data());
            for (int i=0; i<h; ++i) {
                ev[i]+=own?q[i]*e[i]:e[i];
                if (own) br[i]=std::max(br[i],b[i]);
                else br[i]+=b[i];
            }
        }
    }
    bool normalize(int count,int c0,int c1) {
        prob[0].resize(c0); prob[1].resize(c1);
        for (int id=0;id<count;++id) {
            auto n=meta+4*id;
            int s=n[0], k=n[1];
            if (s==-1) continue;
            if (s<0 || s>1 || k<1 || k>12) return false;
            int w=seat==s?h:v;
            if (n[3]<0 || n[3]+k*w>int(prob[s].size())) return false;
            for (int i=0;i<w;++i) {
                int start=n[3]+i;
                double total=0;
                for (int a=0;a<k;++a) {
                    double f=policy[s][start+a*w];
                    if (!std::isfinite(f)||f<0) return false;
                    total+=f;
                }
                for (int a=0;a<k;++a)
                    prob[s][start+a*w]=total?policy[s][start+a*w]/total:1./k;
            }
        }
        return true;
    }
};

extern "C" __declspec(dllexport)
int evaluate(int count,int c0,int c1,int seat,int h,int v,const Mask *hero,const Mask *opp,
             const int *hr,const int *vr,const int *meta,const int *edges,
             const float *p0,const float *p1,const double *weights,double *ev,double *br,int direct) {
    if (seat<0||seat>1||h<=0||v<=0||count<=0||count>1024) return -1;
    River r{};
    r.h=h; r.v=v; r.seat=seat; r.hero=hero; r.opp=opp; r.hr=hr; r.vr=vr;
    r.meta=meta; r.edges=edges; r.policy[0]=p0; r.policy[1]=p1; r.direct=direct!=0;
    for (int i=0;i<h;++i)
        if (std::popcount(hero[i])!=2 || (hero[i]>>52) || hr[i]<0 || hr[i]>h+v) return -2;
    for (int i=0;i<v;++i)
        if (std::popcount(opp[i])!=2 || (opp[i]>>52) || vr[i]<0 || vr[i]>h+v) return -3;
    if (!r.normalize(count,c0,c1)) return -4;
    r.prepare();
    r.visit(0,Vec(weights,weights+v),ev,br);
    return 0;
}
